'use strict';
// Bake semantic UV masks from the reviewed skins. The meshes, weights and
// original textures are immutable; these masks separate skin/hair/garments.
const fs=require('node:fs'),path=require('node:path'),zlib=require('node:zlib'),{createHash}=require('node:crypto'),T=require('three');
const {acquireHuman}=require('../../tests/support/load-room-presence.cjs');
const ROOT=path.resolve(__dirname,'../..'),OUT=path.join(ROOT,'packages/tools/collaboration/assets/humans'),ids=['human-f07','human-m04','human-f04','human-m06'];
const smooth=(a,b,x)=>{const t=Math.max(0,Math.min(1,(x-a)/(b-a)));return t*t*(3-2*t);};
function crc(bytes){let c=0xffffffff;for(const b of bytes){c^=b;for(let i=0;i<8;i++)c=c&1?0xedb88320^(c>>>1):c>>>1;}return(c^0xffffffff)>>>0;}
function chunk(name,bytes){const tag=Buffer.from(name),out=Buffer.alloc(bytes.length+12);out.writeUInt32BE(bytes.length);tag.copy(out,4);bytes.copy(out,8);out.writeUInt32BE(crc(Buffer.concat([tag,bytes])),bytes.length+8);return out;}
function png(size,pixels){const header=Buffer.alloc(13);header.writeUInt32BE(size);header.writeUInt32BE(size,4);header[8]=8;header[9]=2;const rows=Buffer.alloc(size*(size*3+1));for(let y=0;y<size;y++)Buffer.from(pixels.buffer,y*size*3,size*3).copy(rows,y*(size*3+1)+1);return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk('IHDR',header),chunk('IDAT',zlib.deflateSync(rows,{level:9})),chunk('IEND',Buffer.alloc(0))]);}
function raster(mask,uv,values){
 const n=mask.size,p=uv.map(row=>[row[0]*(n-1),row[1]*(n-1)]),[a,b,c]=p,area=(b[1]-c[1])*(a[0]-c[0])+(c[0]-b[0])*(a[1]-c[1]);if(Math.abs(area)<.0001)return;
 for(let y=Math.max(0,Math.floor(Math.min(...p.map(v=>v[1]))));y<=Math.min(n-1,Math.ceil(Math.max(...p.map(v=>v[1]))));y++)for(let x=Math.max(0,Math.floor(Math.min(...p.map(v=>v[0]))));x<=Math.min(n-1,Math.ceil(Math.max(...p.map(v=>v[0]))));x++){
  const u=((b[1]-c[1])*(x+.5-c[0])+(c[0]-b[0])*(y+.5-c[1]))/area,v=((c[1]-a[1])*(x+.5-c[0])+(a[0]-c[0])*(y+.5-c[1]))/area,w=1-u-v;if(Math.min(u,v,w)<-.01)continue;
  const offset=(y*n+x)*3;for(let k=0;k<3;k++)mask.pixels[offset+k]=Math.max(mask.pixels[offset+k],Math.round(Math.max(0,Math.min(1,u*values[0][k]+v*values[1][k]+w*values[2][k]))*255));
 }
}
function dilate(mask){for(let pass=0;pass<2;pass++){const old=mask.pixels.slice(),n=mask.size;for(let y=1;y<n-1;y++)for(let x=1;x<n-1;x++){const i=(y*n+x)*3;if(old[i]+old[i+1]+old[i+2])continue;for(const j of [i-3,i+3,i-n*3,i+n*3])if(old[j]+old[j+1]+old[j+2]){mask.pixels.set(old.subarray(j,j+3),i);break;}}}}
async function run(){
 const files=[];
 for(const id of ids){
  const resource=await acquireHuman(id),model=resource.model,masks={head:{size:512,pixels:new Uint8Array(512*512*3)},body:{size:256,pixels:new Uint8Array(256*256*3)}};model.updateWorldMatrix(true,true);
  model.traverse(mesh=>{
   if(!mesh.isSkinnedMesh||/opacity/.test(mesh.material.name))return;const kind=/head/.test(mesh.material.name)?'head':'body',g=mesh.geometry,pos=g.attributes.position,uv=g.attributes.uv,joints=g.attributes.skinIndex,weights=g.attributes.skinWeight,values=[];
   let parent=mesh;while(parent&&!parent.userData.avatarPart)parent=parent.parent;const part=parent&&parent.userData.avatarPart;
   for(let i=0;i<pos.count;i++){
    // These reviewed GLBs store canonical eye-relative bind vertices; the
    // legacy mesh matrix is cancelled by inverse binds during skinning.
    const point=new T.Vector3().fromBufferAttribute(pos,i);let eye=0,mouth=0,hand=0,forearm=0,foot=0;
    for(let k=0;k<4;k++){const bone=mesh.skeleton.bones[joints.array[i*4+k]],weight=weights.array[i*4+k];if(!bone)continue;const name=bone.userData.name||bone.name;if(/(?:L|R)Eye$/.test(name))eye+=weight;if(/Tongue/.test(name))mouth+=weight;if(/Hand|Finger/.test(name))hand+=weight;if(/Forearm/.test(name))forearm+=weight;if(/Foot|Toe/.test(name))foot+=weight;}
    if(kind==='head'){
     const threshold=.085-.11*smooth(-.025,.085,point.z),hair=smooth(threshold-.012,threshold+.012,point.y);
     values.push(eye>.55?[0,0,1]:mouth>.5?[0,0,0]:[1-hair,hair,0]);
    }else{const skin=part==='leftHand'||part==='rightHand'||hand>.55;values.push(skin?[1,0,0]:foot>.55?[0,0,0]:[0,0,1]);}
   }
   const index=g.index;for(let i=0;i<(index?index.count:pos.count);i+=3){const indices=[0,1,2].map(k=>index?index.array[i+k]:i+k);raster(masks[kind],indices.map(j=>[uv.getX(j),uv.getY(j)]),indices.map(j=>values[j]));}
  });
  for(const [kind,mask]of Object.entries(masks)){dilate(mask);const bytes=png(mask.size,mask.pixels),file=id+'-'+kind+'-mask.png';fs.writeFileSync(path.join(OUT,file),bytes);files.push({file,bytes:bytes.length,sha256:createHash('sha256').update(bytes).digest('hex'),size:mask.size});}
  resource.release();console.log(id+': skin, scalp/hair, eyes and garment masks baked.');
 }
 const source=ids.map(id=>({file:id+'.glb',sha256:createHash('sha256').update(fs.readFileSync(path.join(OUT,id+'.glb'))).digest('hex')}));fs.writeFileSync(path.join(OUT,'customization.json'),JSON.stringify({version:1,generator:'tooling/modeling/build-avatar-customization-masks.cjs',channels:{head:['skin','hair','eyes'],body:['skin','unused','garment']},source,files},null,2)+'\n');
}
if(require.main===module)run().catch(error=>{console.error(error);process.exitCode=1;});module.exports={run};
