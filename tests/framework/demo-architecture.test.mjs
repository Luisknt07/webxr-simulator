import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {readFileSync} from 'node:fs';

const require = createRequire(import.meta.url), THREE = require('three');
const catalog = require('../../projects/smarttwin/scenes/vr-robot-dispatch.json').project;
const {roomArchitecture} = require('../../projects/smarttwin/RoomArchitecture.cjs');
const rows = catalog.document.rooms.hall.additions;
const finish = row => row.behaviors.find(b => b.type === 'surfaceMaterial');
const cad = require('../../packages/tools/cad/schema/position-codec.cjs');
function staticBoxes(row) {
  const matrix = new THREE.Matrix4().compose(new THREE.Vector3(...row.position),new THREE.Quaternion(...row.quaternion),new THREE.Vector3(...row.scale));
  if (row.descriptor.type === 'box') return [new THREE.Box3(new THREE.Vector3(-.5,-.5,-.5),new THREE.Vector3(.5,.5,.5)).applyMatrix4(matrix)];
  if (row.descriptor.type !== 'cad') return [];
  const coordinates = cad.decode(row.descriptor.mesh.positions,540000), boxes = [];
  // These authored CAD banks contain unindexed axis-aligned boxes, 12 triangles each.
  assert.equal(coordinates.length%108,0,row.name);
  for (let offset=0;offset<coordinates.length;offset+=108) {
    const points = [];
    for (let at=offset;at<offset+108;at+=3) points.push(new THREE.Vector3().fromArray(coordinates,at));
    assert.equal(new Set(points.map(p=>p.toArray().join(','))).size,8,row.name);
    boxes.push(new THREE.Box3().setFromPoints(points).applyMatrix4(matrix));
  }
  return boxes;
}
test('the authored building, frames, raised doors, bridge plates, cargo seams and bay paint have no competing faces', () => {
  const boxes = rows.filter(row => row.visible!==false && !row.name.startsWith('Guía')).flatMap(row=>staticBoxes(row).map(box=>({name:row.name,box})));
  for (const [i,a] of boxes.entries()) for (let j=i+1;j<boxes.length;j++) {
    const b = boxes[j];
    for (const [normal,u,v] of [['x','y','z'],['y','z','x'],['z','x','y']]) {
      const overlap = axis => Math.min(a.box.max[axis],b.box.max[axis])-Math.max(a.box.min[axis],b.box.min[axis]);
      if (Math.min(overlap(u),overlap(v))<.0001) continue;
      for (const face of ['min','max']) assert(Math.abs(a.box[face][normal]-b.box[face][normal])>.0001,
        a.name+' / '+b.name+' share '+(overlap(u)*overlap(v)).toFixed(5)+' m² on their '+face+' '+normal+' faces');
    }
  }
  for (const [id,sign] of [['REC-01',-1],['DES-01',1]]) {
    const panel = staticBoxes(rows.find(row=>row.name===id+' · puerta seccional elevada'))[0];
    const wall = staticBoxes(rows.find(row=>row.name==='CEDI · dintel de acceso' && row.position[0]===12.4 && Math.sign(row.position[2])===sign))[0];
    assert(sign>0 ? wall.min.z-panel.max.z>.01 : panel.min.z-wall.max.z>.01);
    const ribs = staticBoxes(rows.find(row=>row.name===id+' · guías y perfiles interiores')).filter(box=>box.min.y>3.5);
    assert.equal(ribs.length,3);
    for (const rib of ribs) assert(sign>0 ? rib.min.z<panel.min.z-.005 : rib.max.z>panel.max.z+.005);
  }
});
const environmentCode = readFileSync(new URL('../../apps/public-viewer/IndustrialEnvironment.js',import.meta.url),'utf8')
  .replace(/^import .*;\r?\n/gm,'').replace('export default function createIndustrialEnvironment','return function createIndustrialEnvironment');
const createEnvironment = new Function('THREE','industrialLighting','industrialSurfaces',environmentCode)(THREE,
  require('../../packages/render-three/schema/industrial-lighting.js'),require('../../packages/render-three/schema/industrial-surfaces.js'));

test('public demo binds the six authored PBR images, shares textures and releases the desktop tier on entering XR', async () => {
  const scene = new THREE.Scene(), additions = new Map(), settings = new Map(), loads = [], releases = [];
  const selected = rows.filter(row => /suelo continuo|pared lateral|vidrio del ventanal|pared de muelles|dintel de acceso/.test(row.name));
  for (const row of selected) {
    const object = new THREE.Mesh(new THREE.BoxBufferGeometry(),new THREE.MeshStandardMaterial());
    object.name = row.name; scene.add(object);
    additions.set(row.id,{object,descriptor:row.descriptor}); settings.set(object,row.behaviors);
    if (row.name.includes('vidrio')) continue;
    assert(finish(row).normalMap && finish(row).roughnessMap && finish(row).texture);
  }
  const document = {roomId:'hall',studio:{...catalog.document.studio,entities:[]},additions,getBehaviors:object=>settings.get(object)};
  const oldImage = globalThis.Image, oldLoad = THREE.TextureLoader.prototype.load;
  globalThis.Image = class {};
  THREE.TextureLoader.prototype.load = function(url, done) {
    const texture = new THREE.Texture();
    loads.push(url);texture.addEventListener('dispose',()=>releases.push(url)); queueMicrotask(()=>done(texture)); return texture;
  };
  let environment;
  try {
    const ctx = {graphics:{getLimits:()=>({tier:'high',textureEdge:1024})}};
    environment = createEnvironment(scene,document,ctx);
    const settled = () => new Promise(resolve => setImmediate(resolve));
    await settled();
    const floor = additions.get(selected.find(row=>row.name.includes('suelo')).id).object.material;
    const glass = additions.get(selected.find(row=>row.name.includes('vidrio')).id).object.material;
    const walls = selected.filter(row=>finish(row).preset==='wall-panel').map(row=>additions.get(row.id).object.material);
    assert.equal(loads.length,6);assert(loads.every(url=>url.endsWith('-1024.webp')));
    assert.equal(floor.map.encoding,THREE.sRGBEncoding);assert.equal(floor.normalMap.encoding,THREE.LinearEncoding);
    assert.equal(floor.roughnessMap.encoding,THREE.LinearEncoding);assert.equal(floor.roughnessMap,floor.metalnessMap);
    assert(walls.every(material=>material.map===walls[0].map));
    assert.equal(glass.opacity,.19);assert.equal(glass.transparent,true);assert.equal(glass.depthWrite,false);
    ctx.vrMode = true;environment.sync();await settled();
    assert.equal(releases.length,6);assert.equal(loads.length,12);assert(floor.normalMap.name.endsWith('-512.webp'));
    environment.sync();assert.equal(loads.length,12);
    environment.dispose();assert.equal(releases.length,12);assert.equal(floor.map,null);
    assert.equal(glass.transparent,false);assert.equal(glass.depthWrite,true);
  } finally {
    environment?.dispose();
    THREE.TextureLoader.prototype.load = oldLoad;
    if (oldImage === undefined) delete globalThis.Image; else globalThis.Image = oldImage;
    for(const {object} of additions.values()){object.geometry.dispose();object.material.dispose();}
  }
});

test('only immutable old demo-room shells receive clerestories while saved equipment, operations and private edits survive', () => {
  const legacy = structuredClone(catalog), room = legacy.document.rooms.hall;
  room.additions = room.additions.filter(row => !row.name.includes('del ventanal'));
  for (const wall of room.additions.filter(row => row.name.includes('pared lateral'))) {
    wall.position[1] = 2.8;wall.scale[1] = 5.6;
    wall.behaviors = wall.behaviors.filter(b=>b.type!=='surfaceMaterial');
  }
  const machine = room.additions.find(row => row.behaviors.some(b => b.type==='vehicle'));
  const oldEquipment = {...machine,id:'custom-public-99',name:'Equipo guardado en una versión anterior'};
  room.additions.push(oldEquipment);
  const saved = JSON.stringify(legacy);
  assert.equal(roomArchitecture(legacy,'personal-project',()=>catalog),legacy);
  assert.equal(roomArchitecture(legacy,'public-other-scene',()=>catalog),legacy);
  for (const source of ['public-vr-robot-dispatch','library-vr-robot-dispatch']) {
    const result = roomArchitecture(legacy,source,()=>catalog), updated = result.document.rooms.hall.additions;
    assert.equal(JSON.stringify(legacy),saved);
    assert.equal(result.revision,legacy.revision);
    assert.equal(updated.length,room.additions.length+4);
    assert.equal(new Set(updated.map(row=>row.id)).size,updated.length);
    assert.equal(updated.find(row=>row.id===oldEquipment.id),oldEquipment);
    assert.equal(updated.find(row=>row.id===machine.id),machine);
    assert.equal(updated.filter(row=>row.name.includes('del ventanal')).length,4);
    assert(updated.filter(row=>row.name.includes('pared lateral')).every(row=>row.scale[1]===3.72));
    assert.equal(roomArchitecture(result,source,()=>catalog),result);
    assert.equal(roomArchitecture(catalog,source,()=>catalog),catalog);
  }
});

test('an immutable session that already has windows also upgrades its old dock faces and preserves queue state', () => {
  const project = structuredClone(catalog), legacy = project.document.rooms.hall.additions;
  const raised = legacy.find(row => row.name==='DES-01 · puerta seccional elevada');
  raised.position = [0,0,0];
  const queue = legacy.find(row=>row.name.endsWith('al camión DES-01'));
  const queueState = queue.behaviors.find(b => b.type==='palletQueue'); queueState.running=false;
  const result = roomArchitecture(project,'public-vr-robot-dispatch',()=>catalog);
  const newRows = result.document.rooms.hall.additions;
  assert.equal(legacy.length,newRows.length);
  assert.deepEqual(newRows.find(row=>row.id===raised.id).position,[12.4,3.92,9.87]);
  assert.equal(newRows.find(row=>row.id===queue.id).behaviors,queue.behaviors);
  assert.deepEqual(raised.position,[0,0,0]);
  assert.equal(roomArchitecture(result,'public-vr-robot-dispatch',()=>catalog),result);
});

test('only the demo assembly bed is reoriented toward R1 in old catalog rooms', () => {
  const project = structuredClone(catalog), rows = project.document.rooms.hall.additions;
  const bed = rows.find(row => row.behaviors.some(b => b.type === 'palletQueue' && b.palletize));
  const authored = bed.quaternion.slice();
  assert(Math.abs(authored[1]+Math.SQRT1_2)<1e-8);
  bed.quaternion = [0,0,0,1];
  assert.equal(roomArchitecture(project,'personal-project',()=>catalog),project);
  const result = roomArchitecture(project,'public-vr-robot-dispatch',()=>catalog);
  const updated = result.document.rooms.hall.additions;
  for (let i=0;i<rows.length;i++) {
    if (rows[i]===bed) {
      assert.deepEqual(updated[i].quaternion,authored);
      assert.equal(updated[i].behaviors,bed.behaviors);
    } else assert.equal(updated[i],rows[i]);
  }
  assert.deepEqual(bed.quaternion,[0,0,0,1]);
  assert.equal(roomArchitecture(result,'public-vr-robot-dispatch',()=>catalog),result);
});
