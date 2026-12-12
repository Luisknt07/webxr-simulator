'use strict';
const assert = require('node:assert/strict'), THREE = require('three'), factory = require('../../modules/logistica-industrial/functions/presentacion/schema/industrialFloor');
for (const yaw of [0, .7, -Math.PI / 2]) for(const surface of [0,1]) {
  const height=surface?1.75:.026;
  const plan = {type: 'industrialFloor', version: 1, bounds: [-5, -5, 5, 5], floorY: .2, signs: [[0, 0, yaw, 0, 4,height,surface], [2, 0, yaw, 1, 3,height,surface]]};
  const visual = factory.createVisual(THREE, plan, () => ({getContext: () => ({clearRect() {}, fillText() {}})}));
  assert(!visual.children.some(mesh=>mesh.name==='Soportes de señalética'));const face=visual.children.find(mesh=>mesh.name.startsWith('Señales de seguridad'));assert(!face.material.transparent&&face.material.depthWrite);assert.deepEqual(visual.userData.industrialFloorObstacleBounds,[]);
  if(!surface){assert(face.geometry.boundingBox.min.y>.226);assert(face.geometry.boundingBox.max.y<.2301,'Floor signs stay within millimetres of their substrate.');}
  assert(face.geometry.attributes.color,'Standard safety colours share one vertex-colour batch.');
  const lettering = visual.children.filter(mesh => /^Rótulos/.test(mesh.name)); assert.equal(lettering.length, 1);assert(lettering.every(mesh=>mesh.renderOrder>face.renderOrder),'Text is composited after the opaque sign.');
  const maps = new Set(lettering.map(mesh => mesh.material.map)); assert.equal(maps.size, 1, 'Surface signs share a single atlas and material batch.');
  lettering.forEach(mesh => {
    const {position, normal, uv} = mesh.geometry.attributes; assert.equal(position.count,8,'Each mounted sign has exactly one outward reading face.');
    assert(mesh.material.isMeshBasicMaterial); assert.equal(mesh.material.side, THREE.FrontSide); assert.equal(mesh.material.toneMapped, false); assert.equal(mesh.receiveShadow, false);
    for(let base=0;base<position.count;base+=4){
    const expected=surface?new THREE.Vector3(Math.sin(yaw),0,Math.cos(yaw)):new THREE.Vector3(0,1,0);assert(new THREE.Vector3().fromBufferAttribute(normal,base).dot(expected)>.99999);
    for(let i=base;i<base+4;i++){const p=new THREE.Vector3().fromBufferAttribute(position,i);const origin=new THREE.Vector3(base?2:0,.2+height,0);assert(Math.abs(p.sub(origin).dot(expected)-.004)<1e-6,'Text lies 4 mm outside the supporting surface.');}
    assert(uv.getX(base+1) > uv.getX(base)); assert(uv.getY(base+3) > uv.getY(base));
    const a = new THREE.Vector3().fromBufferAttribute(position, base), b = new THREE.Vector3().fromBufferAttribute(position, base + 1), c = new THREE.Vector3().fromBufferAttribute(position, base + 2); assert(b.sub(a).cross(c.sub(a)).normalize().dot(expected) > .9999, 'Each reading quad faces outward with consistent winding.');
    }
  });
  assert(visual.children.length <= 8);
}
const signs=require('../../packages/render-three/src/SafetySigns.cjs');
for(const [label,kind,category,symbol]of [['PEATONES',0,'mandatory','pedestrian'],['CRUCE DE MONTACARGAS',1,'warning','forklift'],['PROHIBIDO EL PASO',2,'prohibition','pedestrian'],['SALIDA PEATONAL',1,'escape','exit'],['EXTINTOR',0,'fire','extinguisher'],['USO DE EPP',1,'mandatory','helmet'],['NO OBSTRUIR',1,'prohibition','obstruction'],['R2 ALMACEN',1,'information','rack'],['SALIDA S01',1,'information','information']]){
  const art=signs.artwork(label,kind);assert.equal(art.category,category);assert.equal(art.symbol,symbol);assert(art.polygons.every(p=>p.points.every(v=>v.every(Number.isFinite))));
}
const all={type:'industrialFloor',version:1,bounds:[-5,-5,5,5],floorY:0,texts:['PROHIBIDO EL PASO','SALIDA PEATONAL','EXTINTOR','ALTO'],signs:[[0,0,0,0,4],[1,0,0,1,6],[2,0,0,2,8],[3,0,0,3,9],[4,0,0,4,10],[0,2,0,5,0]],walkways:[[-4,-4,-2,4]],zones:[[-1,-1,1,1]],bays:[[2,2,4,4]],crossings:[[-2,2,2,3]],labels:[[0,3,0,1,.4,11]]};
const full=factory.createVisual(THREE,all,()=>({getContext:()=>({clearRect(){},fillText(){}})}));
assert(full.children.length<=8);assert.equal(new Set(full.children.filter(m=>m.material.map).map(m=>m.material.map)).size,1);
const face=full.children.find(m=>m.name.startsWith('Señales de seguridad')),colors=face.geometry.attributes.color;
for(const color of Object.values(signs.COLORS)){const c=new THREE.Color(color).convertSRGBToLinear();assert(Array.from({length:colors.count},(_,i)=>i).some(i=>Math.abs(colors.getX(i)-c.r)<1e-5&&Math.abs(colors.getY(i)-c.g)<1e-5&&Math.abs(colors.getZ(i)-c.b)<1e-5),'Missing safety colour '+color);}
for(const mesh of full.children){const g=mesh.geometry,p=g.attributes.position,n=g.attributes.normal;for(let i=0;i<g.index.count;i+=3){const a=g.index.getX(i),b=g.index.getX(i+1),c=g.index.getX(i+2),cross=new THREE.Vector3().fromBufferAttribute(p,b).sub(new THREE.Vector3().fromBufferAttribute(p,a)).cross(new THREE.Vector3().fromBufferAttribute(p,c).sub(new THREE.Vector3().fromBufferAttribute(p,a)));assert(cross.dot(new THREE.Vector3().fromBufferAttribute(n,a))>0,'Every sign, stripe and floor arrow has outward winding.');}}
assert.throws(()=>factory.normalize({...all,signs:[[0,0,0,signs.catalog.length,4]]}),/Tipo de señal/);
for(const tuple of [[0,0,0,1,4,-1,1],[0,0,0,1,4,1,2],[0,0,0,1,4,1]])assert.throws(()=>factory.normalize({...all,signs:[tuple]}));
assert(face.geometry.boundingBox.max.y<.031,'Legacy signs are attached to the floor instead of floating at eye height.');
for (const preset of signs.catalog.slice(6)) {
  assert.deepEqual(signs.specification('TEXTO PERSONALIZADO', preset.kind), {category: preset.category, symbol: preset.symbol});
  const {polygons} = signs.artwork(preset.text, preset.kind);
  for (const {points} of polygons) {
    assert(points.every(point => point.every(Number.isFinite)), preset.label);
    for (let index = 0; index < points.length; index++) {
      const [a, b, c] = [0, 1, 2].map(offset => points[(index + offset) % points.length]);
      assert((b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]) >= -1e-9, preset.label + ' uses convex pieces with outward winding');
    }
  }
}
const dense = {type: all.type, version: all.version, bounds: all.bounds, floorY: all.floorY};
assert.equal(factory.createVisual(THREE, dense).children.length, 0, 'A blank paint layer does not draw slab joints over the floor texture.');
const presets = signs.catalog.slice(6, 6 + factory.LIMITS.signs - 1).concat(signs.catalog.at(-1));
dense.texts = presets.map(preset => preset.text);
dense.signs = presets.map((preset, index) => [index % 8 - 4, Math.floor(index / 8) - 4, 0, preset.kind, factory.LABELS.length + index]);
const denseVisual = factory.createVisual(THREE, dense, () => ({getContext: () => ({clearRect() {}, fillText() {}})}));
const atlas = denseVisual.children.find(mesh => mesh.material.map).material.map.image;
assert.deepEqual([atlas.width, atlas.height], [1024, 1024]);
assert.equal(denseVisual.children.filter(mesh => mesh.material.map).length, 2);
assert.equal(new Set(denseVisual.children.filter(mesh => mesh.material.map).map(mesh => mesh.material.map)).size, 1);
console.log('Industrial signs: floor/wall mounting, millimetre surface clearance, outward readable faces, standard pictograms/colours, floor stripes, one atlas and at most eight batches passed.');
