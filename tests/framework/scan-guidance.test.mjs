import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash,webcrypto} from 'node:crypto';
import {createContext,runInContext} from 'node:vm';
import {readFileSync} from 'node:fs';
import {calibrateDepth,guideGroup,supportedPrior} from '../../packages/scene-capture/GuidedDepth.mjs';
import {triangulateGrid,toScene,identity} from '../../packages/scene-capture/ScanStructure.mjs';
import {depthField,measuredGrid} from '../../packages/scene-capture/DenseDepth.mjs';
import {observedSurface,surfaceGlb} from '../../packages/scene-capture/PhotoSurface.mjs';
import {refinementPlan} from '../../packages/scene-capture/RefineSweep.mjs';

const cols=76,rows=60,width=160,height=128,focal=117;
function plane(index,eye){
  // Known tilted plane viewed after lateral translation. Withhold a large
  // square from all cameras, independent of the calibration control blocks.
  const truth=(x,y)=>(1+.52*(x-width/2)/focal+.13*(y-height/2)/focal)/(1-.52*eye);
  const values=new Float32Array(cols*rows);
  for(let i=0;i<values.length;i++){
    const x=i%cols,y=Math.floor(i/cols);
    if(x<23||x>=50||y<21||y>=42)values[i]=truth(4+2*x,4+2*y);
  }
  const local=triangulateGrid({width,height,focal,spacing:2,cols,rows},values,values.slice());
  const mesh=toScene(local,{offset:[eye,0,0],scale:1,basis:identity()});
  mesh.index=index;mesh.refs=[0,1,2];mesh.rgb=new Uint8Array(3*mesh.count).fill(140);
  const field={...depthField(mesh),image:{w:width,h:height},rgb:new Uint8Array(3*cols*rows).fill(140)};
  const map=Float32Array.from({length:width*height},(_,i)=>2.35*truth(i%width,Math.floor(i/width))+.2);
  return {mesh,field,prediction:{map,w:width,h:height},truth};
}

test('neural assistance fills a tilted surface and preserves all stereo and measurement buffers',async()=>{
  const shots=[0,-.075,.075].map((x,i)=>plane(i,x)),group=shots.map(s=>s.mesh);
  const original=structuredClone(group),views=shots.map(s=>s.field);
  const output=guideGroup(group,views,new Map(shots.map((v,i)=>[i,v.prediction])));
  assert.deepEqual(group,original);
  for(const [i,m] of output.entries()){
    assert.ok(m.neural.added>440&&m.neural.checks>300&&m.neural.p90<.0001);
    assert.ok(m.coverage>group[i].coverage+.09&&m.coverage<=1);
    for(const name of ['observed','uv','positions','triangles','rgb']){
      const old=group[i][name];
      assert.deepEqual(m[name].subarray(0,old.length),old);
    }
    assert.deepEqual(measuredGrid(m),measuredGrid(group[i]));
    assert.deepEqual(observedSurface(m),observedSurface(group[i]));
    assert.ok(m.triangles.every(k=>k<m.count));
    for(let k=group[i].count;k<m.count;k++){
      const x=m.uv[2*k]*width-.5,y=m.uv[2*k+1]*height-.5;
      assert.ok(Math.abs(-m.positions[k*3+2]*shots[i].truth(x,y)-1)<.001);
      assert.equal(m.observed[k],0);
    }
  }
  const hq=refinementPlan({groups:[output],registration:[{stations:[]}]});
  assert.deepEqual(hq[0].surfaces[0].depth,measuredGrid(group[0]));
  for(const [i,s] of hq[0].surfaces.entries()){
    assert.deepEqual(s.grid,group[i].grid);
    assert.equal(s.coverage,group[i].coverage);
    assert.deepEqual(s.guidedGrid,output[i].grid);
    assert.equal(s.guidedCoverage,output[i].coverage);
  }
  const bytes=await surfaceGlb(output,output.map(()=>new Blob([new Uint8Array(1)]))).arrayBuffer();
  const length=new DataView(bytes).getUint32(12,true);
  const data=JSON.parse(new TextDecoder().decode(new Uint8Array(bytes,20,length)));
  for(const node of data.nodes)assert.ok(node.extras.neuralAssistance&&node.extras.estimatedVertices>0&&node.extras.relativeScale);
});

test('constant or invalid outputs, unanchored scenes and repeated cameras cannot create geometry',()=>{
  const {mesh,prediction}=plane(0,0);
  const invalid=prediction.map.slice();invalid[4*width+4]=NaN;
  for(const map of [invalid,prediction.map.slice(2),prediction.map.slice().fill(3),prediction.map.map(v=>8-v)]){
    assert.equal(calibrateDepth(mesh,{...prediction,map}),undefined);
  }
  assert.equal(calibrateDepth({...mesh,observed:new Uint8Array(mesh.count)},prediction),undefined);
  const list=[0,1,2].map(i=>plane(i,0)),group=list.map(s=>s.mesh);
  assert.deepEqual(guideGroup(group,list.map(s=>s.field),new Map(list.map((s,i)=>[i,s.prediction]))),group);
});

test('an inconsistent surface cannot occlude a background observed in multiple cameras',()=>{
  const views=[0,-.08,.08].map((x,i)=>{
    const {field,mesh,prediction}=plane(i,x);
    return {...field,prior:calibrateDepth(mesh,prediction)};
  });
  const mid=30*cols+35;
  const base=supportedPrior(views[0],views);
  assert.ok(base[mid]>0);
  for(const view of views.slice(1))view.prior.anchors.fill(.38);
  assert.equal(supportedPrior(views[0],views)[mid],0);
});

test('spatial holdouts expose disparity failures that only affect the evaluation blocks',()=>{
  const {mesh,prediction}=plane(0,0);
  for(let i=0;i<mesh.grid.length;i++)if((Math.floor(i%cols/8)+3*Math.floor(i/cols/8))%5===0)mesh.grid[i]*=1.6;
  const check=calibrateDepth(mesh,prediction);
  assert.ok(check.median>.3&&check.p90>.3);
  const shots=[plane(0,0),plane(1,.08),plane(2,-.08)];
  const result=guideGroup([mesh,shots[1].mesh,shots[2].mesh],shots.map(s=>s.field),new Map(shots.map((s,i)=>[i,s.prediction])));
  assert.equal(result[0],mesh);
});

test('the model distributed with the scanner matches the reviewed weight file and worker',()=>{
  const dir=new URL('../../packages/tools/ai/assets/',import.meta.url);
  const hash=createHash('sha256').update(readFileSync(new URL('models/depth-anything-v2-small-uint8.onnx',dir))).digest('hex');
  assert.equal(hash,'fcf51f1b230362b28690bb9d1809bf0431f29cad20534e3f589bd7285547f20d');
  for(const file of ['depth-worker.js','models/depth-anything-NOTICE.txt']){
    assert.ok(readFileSync(new URL(file,dir),'utf8').includes(hash));
  }
});

test('the depth worker reports failure once and stops its queue when the model is offline or corrupted',async()=>{
  const source=readFileSync(new URL('../../packages/tools/ai/assets/depth-worker.js',import.meta.url),'utf8');
  for(const offline of [true,false]){
    const messages=[],requests=[];
    const self={location:{href:'https://example.test/webxr-simulator/packages/tools/ai/assets/depth-worker.js'},
      postMessage:value=>messages.push(value)};
    const ctx=createContext({URL,self,importScripts(){},ort:{env:{wasm:{}}},crypto:webcrypto,
      fetch:async path=>{
        requests.push(path);
        if(offline)throw new Error('offline');
        return {ok:true,arrayBuffer:async()=>new Uint8Array([0,1,2]).buffer};
      }});
    runInContext(source,ctx);
    for(let i=0;i<3;i++)self.onmessage({data:{index:i}});
    await runInContext('queue',ctx);
    assert.deepEqual(requests,['models/depth-anything-v2-small-uint8.onnx']);
    assert.equal(messages.length,1);
    assert.equal(messages[0].unavailable,true);
  }
});
