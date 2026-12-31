// Offline adapter for open-anatomy-3d@0.1.0. Keep the registered metre-space coordinates.
// r112 has no EXT_meshopt_compression loader. Decode once, then write indexed GLB 2.
import fs from 'node:fs';
import assert from 'node:assert/strict';
import {MeshoptDecoder,MeshoptSimplifier} from 'meshoptimizer';
await Promise.all([MeshoptDecoder.ready,MeshoptSimplifier.ready]);
const src=process.argv[2]||'data/build/atlas/body/package';
const bytes=fs.readFileSync(src+'/models/anatomy-female.glb');
const end=20+bytes.readUInt32LE(12),doc=JSON.parse(bytes.subarray(20,end));
const decoded=doc.bufferViews.map(v=>{
  const c=v.extensions.EXT_meshopt_compression,dst=new Uint8Array(v.byteLength);
  MeshoptDecoder.decodeGltfBuffer(dst,c.count,c.byteStride,bytes.subarray(end+8+c.byteOffset,end+8+c.byteOffset+c.byteLength),c.mode,c.filter);
  return dst.buffer;
});
const gltf={asset:{version:'2.0',copyright:'BodyParts3D © The Database Center for Life Science, HuBMAP HRA, modified by open-anatomy-3d (https://github.com/MervinR07/open-anatomy-3d). SMART-TWIN: internal anatomy, reindexed and simplified. CC BY 4.0 https://creativecommons.org/licenses/by/4.0/'},scene:0,scenes:[{nodes:[]}],nodes:[],meshes:[],accessors:[],bufferViews:[]};
const chunks=[];
let size=0,triangles=0;
function store(arr,description){
  const bufferView=gltf.bufferViews.push({buffer:0,byteOffset:size,byteLength:arr.byteLength})-1;
  chunks.push(Buffer.from(arr.buffer));size+=arr.byteLength;
  if(size%4){chunks.push(Buffer.alloc(4-size%4));size+=4-size%4;}
  return gltf.accessors.push({bufferView,...description})-1;
}
for(const parent of doc.nodes.filter(n=>n.children&&n.name!=='skin')){
  const children=[],name=parent.name;
  gltf.scenes[0].nodes.push(gltf.nodes.push({name,children})-1);
  for(const id of parent.children){
    const n=doc.nodes[id],p=doc.meshes[n.mesh].primitives[0],a=doc.accessors[p.attributes.POSITION],b=doc.accessors[p.indices];
    assert(a.normalized&&a.componentType===5122&&!n.rotation&&n.scale&&n.translation);
    const raw=new Int16Array(decoded[a.bufferView],a.byteOffset||0), stride=doc.bufferViews[a.bufferView].byteStride/2;
    const pos=Float32Array.from({length:a.count*3},(_,i)=>n.translation[i%3]+raw[Math.floor(i/3)*stride+i%3]/32767*n.scale[i%3]);
    let idx=new Uint32Array(new (b.componentType===5123?Uint16Array:Uint32Array)(decoded[b.bufferView],b.byteOffset||0,b.count));
    const ratio=name==='vessels'||name==='nerves'?.42:.30;
    const target=Math.max(160,Math.round(idx.length*ratio/3))*3;
    if(target<idx.length)[idx]=MeshoptSimplifier.simplify(idx,pos,3,target,.012,['Permissive']);
    const map=new Map(),vertices=[],min=[Infinity,Infinity,Infinity],max=min.map(x=>-x);
    for(let i=0;i<idx.length;i++){
      const old=idx[i];
      if(!map.has(old)){
        map.set(old,map.size);
        for(let j=0;j<3;j++){
          const x=pos[old*3+j];assert(Number.isFinite(x));vertices.push(x);
          min[j]=Math.min(min[j],x);max[j]=Math.max(max[j],x);
        }
      }
      idx[i]=map.get(old);
    }
    const short=map.size<65535;
    const indices=store(short?new Uint16Array(idx):idx,{componentType:short?5123:5125,count:idx.length,type:'SCALAR'});
    const POSITION=store(new Float32Array(vertices),{componentType:5126,count:map.size,type:'VEC3',min,max});
    const mesh=gltf.meshes.push({name:n.name,primitives:[{attributes:{POSITION},indices}]})-1;
    children.push(gltf.nodes.push({name:n.name,mesh})-1);
    triangles+=idx.length/3;
  }
  console.log(name,children.length);
}
gltf.buffers=[{byteLength:size}];
const json=Buffer.from(JSON.stringify(gltf)),len=4*Math.ceil(json.length/4);
const header=Buffer.alloc(28+len,32);
[0x46546c67,2,header.length+size,len,0x4e4f534a].forEach((v,i)=>header.writeUInt32LE(v,i*4));
json.copy(header,20);header.writeUInt32LE(size,20+len);header.writeUInt32LE(0x004e4942,24+len);
console.log(gltf.meshes.length,triangles,size);
fs.writeFileSync('modules/salud/assets/body.glb',Buffer.concat([header,...chunks]));
