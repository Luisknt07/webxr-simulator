'use strict';
const assert=require('node:assert/strict'),THREE=require('three');
const detail=require('../../packages/render-three/schema/industrial-surfaces.js');
const fixture=()=>{
 const scene=new THREE.Scene(),root=new THREE.Group();scene.add(root);const entries=new Map(),settings=new Map();
 const add=(id,name,color,position,scale,rotation=0)=>{const mesh=new THREE.Mesh(new THREE.BoxBufferGeometry(),new THREE.MeshStandardMaterial({color,roughness:.96})),owner=new THREE.Group();owner.name=name;owner.add(mesh);owner.position.fromArray(position);owner.scale.fromArray(scale);owner.rotation.y=rotation;root.add(owner);entries.set(id,{roomId:'hall',object:owner,descriptor:{type:'box',color}});settings.set(owner,[{type:'surfaceMaterial',enabled:true,preset:'custom',color,texture:'',normalMap:'',roughnessMap:'',metalnessMap:'',colorMapMode:'none',overrides:[]}]);return {owner,mesh};};
 const floor=add('floor','CEDI · RV suelo continuo','#657071',[0,-.06,0],[22,.12,18]);
 const walls=[add('a','CEDI · RV pared frontal','#777e80',[0,3,9],[22,6,.18]),add('b','CEDI · RV pared posterior','#777e80',[0,3,-9],[22,6,.18]),add('c','CEDI · RV pared lateral','#777e80',[11,3,0],[18,6,.18],Math.PI/2),add('d','CEDI · RV pared lateral','#777e80',[-11,3,0],[18,6,.18],Math.PI/2)];
 const doc={additions:entries,getRoot:()=>root,getBehaviors:object=>settings.get(object)||[]};return{scene,root,doc,settings,floor,walls};
};
const f=fixture(),adapter=new detail.Detail(THREE),before=f.walls.map(w=>({material:w.mesh.material,geometry:w.mesh.geometry,compile:w.mesh.material.onBeforeCompile,defines:w.mesh.material.defines,extensions:w.mesh.material.extensions}));
adapter.sync(f.doc,'hall',true,1);assert.equal(adapter.stats.textures,2);assert.equal(adapter.stats.materials,5);assert(adapter.stats.bytes<=3*1024*1024);
assert(f.floor.mesh.material.industrialDetailMap);const wallMap=f.walls[0].mesh.material.industrialDetailMap;
assert(f.walls.every(w=>w.mesh.material.industrialDetailMap===wallMap),'All four walls share immutable pixels, not one copy per orientation.');
for(const texture of adapter.maps.values()){
 assert.equal(texture.image.width,512);assert.equal(texture.image.height,512);assert.equal(texture.minFilter,THREE.LinearMipmapLinearFilter);assert.equal(texture.anisotropy,2);assert(texture.generateMipmaps);
 const bytes=texture.image.data;let sum=0,sum2=0,min=255,max=0,alphaMin=255,alphaMax=0;
 for(let i=0;i<bytes.length;i+=4){const value=bytes[i];sum+=value;sum2+=value*value;min=Math.min(min,value);max=Math.max(max,value);alphaMin=Math.min(alphaMin,bytes[i+3]);alphaMax=Math.max(alphaMax,bytes[i+3]);}
 const n=bytes.length/4,variance=sum2/n-(sum/n)**2;assert(variance>25,'Pigment variation must be visible beyond a flat gray grain.');assert(max-min>40);assert(alphaMax-alphaMin>35,'Broken wear/staining has spatially distinct regions.');
}
assert.deepEqual(detail.uvAt('floor',[8,0,4],[0,1,0]),[2,1]);
assert.deepEqual(detail.uvAt('wall',[8,2,4],[0,0,1]),[2,.5]);assert.deepEqual(detail.uvAt('wall',[8,2,4],[1,0,0]),[1,.5]);
assert.deepEqual(detail.uvAt('wall',[8,2,4],[-1,0,0]),[1,.5],'Both side walls preserve metres, without borrowing a long box UV.');
const shader={uniforms:{},vertexShader:THREE.ShaderLib.standard.vertexShader,fragmentShader:THREE.ShaderLib.standard.fragmentShader};
f.walls[0].mesh.material.onBeforeCompile(shader,{});assert(shader.vertexShader.includes('instanceMatrix * industrialLocal'));assert(shader.fragmentShader.includes('industrialPosition.zy'));assert(shader.fragmentShader.includes('dFdx(industrialUv)'));assert(shader.uniforms.industrialDetailMap.value===wallMap);assert.equal(shader.uniforms.industrialFloorY.value,0);
// Bound the idle calls to a single refresh window even on a busy CPU.
const realNow=Date.now, firstScan=adapter.lastScan;
try {
  Date.now=()=>firstScan+349;
  for(let i=0;i<500;i++)adapter.sync(f.doc,'hall',true,1);
  assert.equal(adapter.stats.allocations,2);assert.equal(adapter.stats.scans,1,'Idle frames do not repeatedly traverse/rebuild surfaces.');
  Date.now=()=>firstScan+350;
  adapter.sync(f.doc,'hall',true,1);
  assert.equal(adapter.stats.scans,2,'The periodic scan still discovers external material changes.');
  assert.equal(adapter.stats.allocations,2);
} finally {Date.now=realNow;}
f.walls.forEach((w,i)=>{assert.equal(w.mesh.material,before[i].material);assert.equal(w.mesh.geometry,before[i].geometry);});
// A real user map/colour overrides the automatic recipe and releases its binding.
f.settings.get(f.walls[0].owner)[0].texture='my-wall.jpg';adapter.sync(f.doc,'hall',true,2);assert.equal(f.walls[0].mesh.material.onBeforeCompile,before[0].compile);assert.equal(f.walls[0].mesh.material.industrialDetailMap,undefined);
const held=[...adapter.maps.values()],released=new Set();held.forEach(t=>t.addEventListener('dispose',()=>released.add(t)));adapter.sync(f.doc,'hall',false,3);assert.equal(released.size,2);assert.equal(adapter.stats.textures,0);
f.walls.forEach((w,i)=>{assert.equal(w.mesh.material.onBeforeCompile,before[i].compile);assert.equal(w.mesh.material.defines,before[i].defines);assert.equal(w.mesh.material.extensions,before[i].extensions);assert.equal(w.mesh.material.industrialDetailMap,undefined);});
adapter.dispose();f.root.traverse(n=>{if(n.geometry)n.geometry.dispose();if(n.material)n.material.dispose();});
const copied=fixture(),copyAdapter=new detail.Detail(THREE);copyAdapter.sync(copied.doc,'hall',true,1);const copy=copied.walls[0].mesh.material.clone(),oldHook=copied.walls[0].mesh.material.onBeforeCompile;copy.onBeforeCompile=function(shader,renderer){oldHook.call(this,shader,renderer);shader.uniforms.editorCustomHook={value:1};};copied.walls[0].mesh.material=copy;copyAdapter.sync(copied.doc,'hall',true,2);
const composed={uniforms:{},vertexShader:THREE.ShaderLib.standard.vertexShader,fragmentShader:THREE.ShaderLib.standard.fragmentShader};copy.onBeforeCompile(composed,{});assert.equal((composed.vertexShader.match(/varying vec3 industrialPosition;/g)||[]).length,1,'Editing and cloning a material cannot duplicate the architecture shader declarations.');assert.equal((composed.fragmentShader.match(/vec2 industrialUv =/g)||[]).length,1);assert.equal(composed.uniforms.editorCustomHook.value,1);assert.equal(composed.uniforms.industrialDetailMap.value,copyAdapter.maps.get('wall'));copyAdapter.dispose();copied.root.traverse(node=>{if(node.geometry)node.geometry.dispose();if(node.material)node.material.dispose();});
console.log('Industrial surface detail: wall orientations/metres, pooled relief, idle caching, overrides, restoration and composed editor-clone shaders passed.');

const previousImage = global.Image, requested = [];
global.Image = class {
  constructor() {requested.push(this);}
  removeAttribute(name) {assert.equal(name,'src');this.cancelled=true;}
};
const photographed = fixture(), photos = new detail.Detail(THREE);
try {
  photos.sync(photographed.doc, 'hall', true, 0, 512);
  assert.equal(requested.length, 1);
  assert(requested[0].src.endsWith('/concrete-detail-512.webp'));
  Object.assign(requested[0], {naturalWidth:512, naturalHeight:512});
  requested[0].onload();
  photos.sync(photographed.doc, 'hall', true, 0, 512);
  assert.equal(photos.stats.textures, 1);
  assert.equal(photos.stats.photoEdge, 512);
  assert.equal(photos.maps.size, 0);
  const shared = photographed.floor.mesh.material.industrialDetailMap;
  assert(photographed.walls.every(wall => wall.mesh.material.industrialDetailMap === shared));
  assert.equal(photographed.floor.mesh.material.defines.INDUSTRIAL_SURFACE_PHOTO, 1);
  let disposed = 0; shared.addEventListener('dispose', () => disposed++);
  photos.sync(photographed.doc, 'hall', true, 0, 1024);
  assert.equal(disposed, 1);
  assert.equal(photos.stats.photoEdge, 0);
  assert(!photographed.floor.mesh.material.defines.INDUSTRIAL_SURFACE_PHOTO);
  photos.sync(photographed.doc, 'hall', false, 0);
  assert(requested[1].cancelled);
  assert.equal(photos.stats.textures, 0);
} finally {
  if (previousImage === undefined) delete global.Image;
  else global.Image = previousImage;
  photos.dispose();
  photographed.root.traverse(mesh => {mesh.geometry?.dispose();mesh.material?.dispose();});
}
