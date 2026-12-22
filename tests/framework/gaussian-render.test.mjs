import {test} from 'node:test';
import assert from 'node:assert/strict';
import {projectionMask,routeMask,visibilityDepth} from '../../packages/scene-capture/PhotoSurface.mjs';
import {fieldSorter} from '../../packages/render-three/workers/GaussianReader.mjs';
import {MotionBudget,indexSurface,packBlock,scanBudget,stride,visibleBlocks} from '../../packages/scene-capture/GaussianBlocks.mjs';

const pose={eye:[0,0,0],projection:[1,1],scale:1,view:[1,0,0,0,1,0,0,0,1]};
function wall(cols=161,rows=97){
  const p=[],uv=[],t=[];
  for(let j=0;j<rows;j++)for(let i=0;i<cols;i++){
    p.push(i/cols-.5,j/rows-.5,-2);
    uv.push(i/cols,j/rows);
    if(i+1<cols&&j+1<rows){
      const k=i+cols*j;
      t.push(k,k+1,k+cols,k+cols,k+1,k+1+cols);
    }
  }
  return {positions:Float32Array.from(p),uv:Float32Array.from(uv),triangles:Uint16Array.from(t),
    observed:new Uint8Array(p.length/3).fill(1),index:8,
    transform:{offset:[0,0,0],basis:[[1,0,0],[0,1,0],[0,0,1]]}};
}

test('indexed blocks cover each measured face exactly once and bound quantization in the source frame',()=>{
  const m=wall(),before=structuredClone(m),blocks=indexSurface(m,0);
  assert(blocks.length>1);
  const seen=new Set();
  for(const b of blocks){
    assert(b.count<=4096);
    const data=packBlock(b,m);
    assert.equal(data.byteLength,b.count*stride);
    for(let i=0;i<b.count;i++){
      const id=b.ids[i];seen.add(id);
      for(let j=0;j<9;j++){
        const d=j%3,k=m.triangles[3*id+Math.floor(j/3)];
        const x=b.low[d]+data[11*i+j]/65535*b.span[d];
        assert(Math.abs(x-m.positions[3*k+d])<=b.span[d]/131070+1e-9);
      }
    }
  }
  assert.equal(seen.size,m.triangles.length/3);
  assert.equal([...blocks].reduce((n,b)=>n+b.count,0),seen.size);
  assert.deepEqual(m,before);
  assert.deepEqual(indexSurface(m,0),blocks);
});

test('inferred vertices, holes, jumps and a near-camera outlier cannot produce splats',()=>{
  const m=wall(16,16);
  m.observed[17]=0;
  m.positions[3*45+2]=-.001;
  m.positions[3*84]=317;
  const blocks=indexSurface(m,0);
  assert(blocks.length);
  for(const b of blocks)for(const id of b.ids){
    const face=m.triangles.subarray(id*3,id*3+3);
    assert(!face.some(k=>[17,45,84].includes(k)));
  }
  assert.deepEqual(indexSurface({...m,visualOnly:true},0),[]);
  m.observed.fill(0);
  assert.deepEqual(indexSurface(m,0),[]);
});

test('view planning drops obsolete stops, retains silhouettes, and applies different thresholds on return',()=>{
  const b={source:1,radius:.1,center:[0,0,-2.1],count:100,rim:34,level:0};
  const side={...b,source:2,center:[4,0,-2]},back={...b,source:3,center:[0,0,2]};
  const blocks=[b,side,back];
  const front=visibleBlocks(blocks,pose,80,500,2);
  assert.deepEqual(front.visible,[b]);
  assert.deepEqual(front.prefetch,[side]);
  assert.equal(b.target,34);
  visibleBlocks(blocks,pose,140,500);
  assert.equal(b.level,1);
  visibleBlocks(blocks,pose,400,500);
  assert.equal(b.level,4);
  visibleBlocks(blocks,pose,280,500);
  assert.equal(b.level,4);
  assert.equal(visibleBlocks(blocks,pose,280,9).visible[0].target,9);
  const turn=visibleBlocks(blocks,{...pose,view:[-1,0,0,0,1,0,0,0,-1]},300,100,1);
  assert.deepEqual(turn.visible,[back]);assert.deepEqual(turn.prefetch,[b]);
});

test('motion budget responds to P95, excludes pauses and remains inside memory class',()=>{
  const config=scanBudget(2,true),b=new MotionBudget(config);
  assert(config.blocks<scanBudget(8,false).blocks);
  let now=100;
  for(let j=0;j<26;j++)b.sample(now+=64,true);
  assert(b.limit<config.visible);
  const before=b.limit;
  b.sample(now+=800,false);
  assert.equal(b.limit,before);
  for(let j=0;j<26;j++)b.sample(now+=14,true);
  assert(b.limit>before&&b.limit<=config.visible);
  assert.equal(b.p95,14);
  for(let j=0;j<500;j++)b.sample(now+=86,true);
  assert.equal(b.limit,Math.floor(config.visible*.35));
});

test('canted eyes have distinct transparency orders but one common budget and identical membership',()=>{
  const p=Float32Array.from([-.28,0,-.3,.28,0,-.3,0,.2,-.1,0,.11,-.07,0,.1,-.06]);
  const sort=fieldSorter(p,Float32Array.of(.03,.03,.025,.0002,.0001));
  const eye=[0,0,0],axis=[.2,0,.98],second=[-.2,0,.98];
  const {order,other}=sort({axis,second,limit:3,eye});
  assert.deepEqual([...order],[0,1,2]);assert.deepEqual([...other],[1,0,2]);
  const again=sort({axis,second:axis,limit:3,eye,buffer:order.buffer});
  assert.equal(again.order.buffer,order.buffer);
  assert.equal(again.other,undefined);
  assert.deepEqual([...again.order],[0,1,2]);
  assert.equal(sort({axis,eye}).order.length,5);
});

test('prefetched visibility is identical to the active camera and neighbours cannot create occluders',()=>{
  const m=wall(47,37);
  m.transform.scale=2;
  const camera={width:640,height:480,focal:525,transform:m.transform};
  const request={camera,parts:[{positions:m.positions,uv:m.uv}],observed:true};
  const mask=routeMask(structuredClone(request));
  assert.deepEqual(mask,projectionMask(visibilityDepth({...m,...camera})));
  assert(mask.some((x,i)=>i%4===3&&x===255));
  const guide=routeMask({camera,parts:[{positions:m.positions}],observed:false});
  assert(guide.some((x,i)=>i%4===1&&x>0));
  assert(!guide.some((x,i)=>i%4!==1&&x));
  assert.equal(routeMask({camera,parts:[],observed:false}),null);
});

test('a limited moving view retains nearby detail and an export restores the complete sorted field',()=>{
  const p=[],r=[];
  for(let i=0;i<100;i++){
    p.push(.125,i/1000,-.2);r.push(i<5?.04:.00001);
  }
  p.push(-.5,0,.4);r.push(.12);
  const sort=fieldSorter(new Float32Array(p),new Float32Array(r));
  const query={axis:[0,0,1],eye:[0,0,0],view:[0,0,0,1,.01],limit:35};
  const first=sort(query).order;
  assert.equal(first.length,35);
  assert.deepEqual([...first.slice(0,5)],[0,1,2,3,4]);
  assert(!first.includes(100));
  assert.deepEqual([...sort(query).order],[...first]);
  assert.equal(sort({axis:query.axis}).order.length,101);
});
