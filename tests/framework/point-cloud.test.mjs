import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {Copc} from 'copc';
import cloud from '../../packages/project-model/shared/point-cloud.cjs';
import {validateDocument} from '../../apps/api/server/validation.js';
import {ply,las,lasHeader,lasSampler,frame} from '../../packages/render-three/workers/PointCloudReader.mjs';

const read=data=>async(a,b)=>data.subarray(a,b);
const project=()=>({
  format:'hello-webxr-editor',version:1,rooms:{},
  imports:[{id:'lidar',path:'mapping/flight.copc.laz'},{id:'pic',path:'lobby.jpg'},{id:'out',path:'door.jpeg'}],
  studio:{version:1,environments:[{roomId:'hall',
    pointCloud:{asset:'lidar',up:'z',size:1.4,show:false,clip:[0,0,0,1,1,.75],cuts:[[0,.4,.5,.5,.7,.8]],
      views:[{name:'Vestíbulo',pos:[0,0,.3],target:[0,0,0],stop:'entrance'}]},
    tour360:[{asset:'pic',id:'entrance',title:'Entrada'},{asset:'out',id:'exit',title:'Salida'}]
  }]}
});

test('the scan edits and 360 bookmarks belong to one level and survive API validation',()=>{
  const input=project(),source=input.studio.environments[0].pointCloud;
  source.url='https://example.com';source.vertices=[1,2,3];
  const result=validateDocument(input,v=>v).studio.environments[0].pointCloud;
  assert.deepEqual(result,cloud.normalize(source));
  assert.equal(result.show,false);
  assert.equal(result.views[0].stop,'entrance');
  assert(!('url' in result || 'vertices' in result));
  result.cuts[0][0]=.1;assert.equal(source.cuts[0][0],0);
  assert.deepEqual(cloud.normalize(cloud.preset()),cloud.preset());
  assert(cloud.budget('auto',true)<cloud.budget('auto',false));
});
test('malformed edits and dangling file or photo references fail before save',()=>{
  const view=project().studio.environments[0].pointCloud.views[0];
  for(const patch of [{asset:'https://example.org'},{asset:'missing'},{asset:'pic'},{size:20},{up:'w'},
    {clip:[0,0,0,1,0,1]},{cuts:[[0,0,0,1,2,1]]},{cuts:Array(9).fill(cloud.full)},
    {views:[{...view,stop:'missing'}]},{views:[{...view,pos:view.target}]},{views:[{...view,pos:[1,1,Infinity]}]},
    {views:Array(49).fill(view)},{show:'yes'},{style:'random'},{detail:'unbounded'}]){
    const input=project();Object.assign(input.studio.environments[0].pointCloud,patch);
    assert.throws(()=>validateDocument(input,v=>v));
  }
});
const parsePly=(buffer,limit=200)=>ply(read(buffer),buffer,buffer.length,limit,()=>{});
test('ASCII PLY reads only vertices, preserves RGB and samples the whole route',async()=>{
  const header='ply\r\nformat ascii 1.0\r\nelement vertex 5\r\nproperty double x\r\nproperty float y\r\nproperty float z\r\nproperty uchar red\r\nproperty uchar green\r\nproperty uchar blue\r\nelement face 1\r\nproperty list uchar int vertex_indices\r\nend_header\r\n';
  const data=header+Array.from({length:5},(_,i)=>[i,0,1,10*i,128,200].join(' ')).join('\n')+'\n3 0 1 2';
  const out=await parsePly(Buffer.from(data),3);
  assert.equal(out.count,5);assert.equal(out.span,4);
  assert.deepEqual([...out.color],[0,128,200,20,128,200,40,128,200]);
  assert.deepEqual([...out.position],[-.5,0,0,0,0,0,.5,0,0]);
  await assert.rejects(parsePly(Buffer.from(header)));
  await assert.rejects(parsePly(Buffer.from(data.replace('property double x','property uint unrelated'))));
});
test('binary PLY obeys endianness and removes the geographic origin before float32 conversion',async()=>{
  for(const little of [true,false]){
    const header=Buffer.from('ply\nformat binary_'+(little?'little':'big')+'_endian 1.0\nelement vertex 2\nproperty double x\nproperty double y\nproperty double z\nend_header\n');
    const buffer=Buffer.alloc(48),d=new DataView(buffer.buffer,buffer.byteOffset);
    for(const i of [0,1])d.setFloat64(i*24,9800000+i*.003,little);
    const out=await parsePly(Buffer.concat([header,buffer]));
    assert(Math.abs(out.span-.003)<1e-6);assert.equal(out.position[3],.5);
    await assert.rejects(parsePly(Buffer.concat([header,buffer.subarray(0,38)])));
  }
});
test('LAS 1.2 format 2 uses scale, offset and 16-bit color and rejects a truncated record',async()=>{
  const b=Buffer.alloc(227+52);b.write('LASF');b[24]=1;b[25]=2;b[104]=2;b.writeUInt32LE(227,96);
  b.writeUInt16LE(26,105);b.writeUInt32LE(2,107);
  for(const i of [0,1,2])b.writeDoubleLE(.001,131+8*i);
  b.writeDoubleLE(9876543,155);b.writeInt32LE(800,253);b.writeUInt16LE(65535,247);
  const h=lasHeader(b);
  const out=await las(read(b),h,b.length,2,()=>{});
  assert(Math.abs(out.center[0]-9876543.4)<1e-7);
  assert.deepEqual([...out.color],[255,0,0,0,0,0]);
  await assert.rejects(las(read(b),h,b.length-1,2,()=>{}));
  assert.throws(()=>lasHeader(Buffer.alloc(375)));
});
test('the attributed drone sample streams a usable root without reading all point blocks',async()=>{
  const path=new URL('../../'+cloud.samplePath,import.meta.url);
  const body=fs.readFileSync(path);
  let bytes=0;
  const get=async(a,b)=>{bytes+=b-a;return body.subarray(a,b);};
  const doc=await Copc.create(get),h=lasHeader(body);
  assert(h.copc&&h.compressed);
  const {nodes}=await Copc.loadHierarchyPage(get,doc.info.rootHierarchyPage);
  const root=nodes['0-0-0-0'];
  const data=await Copc.loadPointDataBuffer(get,doc.header,root);
  const out=lasSampler(h,root.pointCount,100);
  const dv=new DataView(data.buffer,data.byteOffset,data.byteLength);
  for(let i=0;i<out.length;i++)out.point(dv,out.index(i)*h.length);
  const p=out.finish(frame(doc.header.min,doc.header.max));
  assert.equal(p.position.length,300);
  assert(p.color.some(c=>c>0));
  assert(p.position.every(x=>Math.abs(x)<=.501));
  assert(Object.keys(nodes).length>10);
  assert.equal(Object.values(nodes).reduce((s,n)=>s+n.pointCount,0),doc.header.pointCount);
  assert(bytes<body.length/3);
  assert(fs.readFileSync(new URL('NOTICE.txt',path),'utf8').includes('Matthew Guertin'));
});
