// Offline. Run with a directory containing HRA metadata.json + the corresponding
// assets named <organ>-female[-left].json and .glb. Keep each anatomical ID.
import fs from 'node:fs';
import {MeshoptSimplifier as simplify} from 'meshoptimizer';
import assert from 'node:assert/strict';
const src=process.argv[2]||'data/build/atlas', out='modules/salud/assets';
const ids=['heart','lung','brain','kidney','liver','pancreas','spleen','eye','small-intestine','large-intestine','trachea'];
await simplify.ready;
fs.mkdirSync(out,{recursive:true});
let records=[];
for(const id of ids){
  const base=src+'/'+id+'-female'+(['eye','kidney'].includes(id)?'-left':'');
  const {license,was_derived_from:source}=JSON.parse(fs.readFileSync(base+'.json','utf8'));
  assert.equal(license,'https://creativecommons.org/licenses/by/4.0/');
  const url=source.distributions.find(d=>d.downloadUrl?.endsWith('.glb')).downloadUrl;
  const raw=fs.readFileSync(base+'.glb'),end=20+raw.readUInt32LE(12);
  assert.equal(raw.readUInt32LE(8),raw.length);
  const gltf=JSON.parse(raw.toString('utf8',20,end)),chunks=[];
  assert(!gltf.images && !gltf.extensionsRequired && !gltf.animations);
  const accessors=[],bufferViews=[];
  let size=0,triangles=0;
  function read(i){
    const a=gltf.accessors[i],v=gltf.bufferViews[a.bufferView];
    const Type=({5123:Uint16Array,5125:Uint32Array,5126:Float32Array})[a.componentType];
    assert(Type&&(!v.byteStride||v.byteStride===12)&&!a.sparse);
    return new Type(raw.buffer,raw.byteOffset+end+8+(v.byteOffset||0)+(a.byteOffset||0),a.count*(a.type==='VEC3'?3:1));
  }
  function store(arr,index=false,bounds){
    const bytes=Buffer.from(arr.buffer,arr.byteOffset,arr.byteLength);
    const pad=(4-bytes.length%4)%4;
    chunks.push(bytes,Buffer.alloc(pad));
    bufferViews.push({buffer:0,byteOffset:size,byteLength:bytes.length});
    size+=bytes.length+pad;
    return accessors.push({bufferView:bufferViews.length-1,componentType:index?(arr instanceof Uint16Array?5123:5125):5126,
      count:arr.length/(index?1:3),type:index?'SCALAR':'VEC3',...bounds})-1;
  }
  let total=gltf.meshes.reduce((n,m)=>n+m.primitives.reduce((a,p)=>a+gltf.accessors[p.indices].count/3,0),0);
  for(const mesh of gltf.meshes)for(const prim of mesh.primitives){
    const pos=read(prim.attributes.POSITION),normal=read(prim.attributes.NORMAL);
    let idx=new Uint32Array(read(prim.indices));
    // Some exports use one vertex per corner. Reunite coincident vertices
    // within each individual structure before simplification.
    const weld=new Map();
    for(let i=0;i<idx.length;i++){
      const k=idx[i]*3, key=pos[k]+','+pos[k+1]+','+pos[k+2];
      if(!weld.has(key))weld.set(key,idx[i]);
      idx[i]=weld.get(key);
    }
    if(total>95000&&idx.length>450){
      // Limit local error, independently for every named structure.
      const target=3*Math.max(50,Math.floor(idx.length/3*60000/total));
      [idx]=simplify.simplify(idx,pos,3,target,.012,['Sparse','Permissive']);
    }
    const map=new Map(),vertices=[],normals=[], min=[Infinity,Infinity,Infinity],max=min.map(x=>-x);
    for(let i=0;i<idx.length;i++){
      const old=idx[i];
      if(!map.has(old)){
        map.set(old,map.size);
        for(let k=0;k<3;k++){
          const v=pos[3*old+k];min[k]=Math.min(min[k],v);max[k]=Math.max(max[k],v);
          vertices.push(v);normals.push(normal[3*old+k]);
        }
      }
      idx[i]=map.get(old);
    }
    triangles+=idx.length/3;
    prim.indices=store(map.size<65535?new Uint16Array(idx):idx,true);
    prim.attributes={POSITION:store(new Float32Array(vertices),false,{min,max}),NORMAL:store(new Float32Array(normals))};
  }
  Object.assign(gltf,{accessors,bufferViews,buffers:[{byteLength:size}]});
  const credit=source.creators.map(x=>x.label).join(', ');
  gltf.asset.copyright=credit+' · HuBMAP / Human Reference Atlas · '+source.id.split('#')[0]+' · '+license+' · SMART-TWIN, geometría optimizada';
  const json=Buffer.from(JSON.stringify(gltf)),length=Math.ceil(json.length/4)*4;
  const header=Buffer.alloc(20+length+8,32);
  [0x46546c67,2,header.length+size,length,0x4e4f534a].forEach((v,i)=>header.writeUInt32LE(v,i*4));
  json.copy(header,20);header.writeUInt32LE(size,20+length);header.writeUInt32LE(0x004e4942,24+length);
  fs.writeFileSync(out+'/'+id+'.glb',Buffer.concat([header,...chunks]));
  records.push({id,title:source.title,credit,license,source:source.id.split('#')[0]+'/',url,triangles,meshes:gltf.meshes.length});
  console.log(id,triangles,size,credit);
}
fs.writeFileSync(out+'/credits.json',JSON.stringify(records,null,2)+'\n');
