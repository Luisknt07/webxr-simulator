import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import SurfaceInk,{surfacePatch} from '../../packages/tools/collaboration/src/SurfaceInk.js';
import schema from '../../packages/tools/collaboration/shared/workshop.cjs';

const ray=(x=0)=>new THREE.Ray(new THREE.Vector3(x,0,2),new THREE.Vector3(0,0,-1));
function fixture() {
  const scene=new THREE.Scene(),group=new THREE.Group();
  const mesh=new THREE.Mesh(new THREE.BoxBufferGeometry(1,1,.006),new THREE.MeshBasicMaterial());
  mesh.geometry.deleteAttribute('uv');
  mesh.userData.editorId='statue';
  scene.add(mesh,group);
  const view={group,nodes:new Map(),workshop:{ctx:{scene,roomId:'lab'},studio:{editor:{root:scene}}}};
  const ink=new SurfaceInk(view);
  const hit=ink.pick(ray(),true);
  const stroke=schema.savedItem({kind:'stroke',color:'#dc4148',width:.036,brush:'spray',line:'solid',shape:'free',
    surface:hit.id,points:[hit.local],faces:[hit.face]});
  return {mesh,group,ink,stroke,hit};
}

test('surface ink hits only the visible face, works without UVs, and clips to actual edges',()=>{
  const {mesh,ink,stroke,hit}=fixture();
  assert.ok(hit.world.distanceTo(new THREE.Vector3(0,0,.003))<1e-6);
  assert.equal(ink.pick(ray(.51)),undefined);
  const edge=ink.pick(ray(.498));
  for(const brush of Object.keys(schema.sketch.brushes)){
    const patch=surfacePatch(mesh,{...stroke,brush,points:[edge.local],faces:[edge.face]});
    const {position,nib}=patch.geometry.attributes;
    assert.ok(position.count>0);
    assert.equal(position.count,nib.count);
    for(let i=0;i<position.count;i++){
      assert.ok(Math.abs(position.getZ(i)-.003)<1e-6);
      assert.ok(position.getX(i)<=.5 && position.getX(i)>.47);
    }
  }
  mesh.visible=false;
  assert.equal(ink.pick(ray()),undefined);
});

test('a round trip preserves local contact and moves the paint with its object',()=>{
  const {mesh,ink,group,stroke}=fixture();
  const node=new THREE.Group();
  group.add(node);
  ink.bind(node,schema.savedItem(JSON.parse(JSON.stringify(stroke))));
  assert.equal(node.children.length,1);
  mesh.rotation.y=.8;
  mesh.position.set(1,2,3);
  group.position.set(.4,0,0);
  ink.tick();
  group.updateMatrixWorld(true);
  assert.ok(node.matrixWorld.elements.every((x,i)=>Math.abs(x-mesh.matrixWorld.elements[i])<1e-6));
  mesh.parent.remove(mesh);
  ink.tick();
  assert.equal(node.visible,false);
  ink.clear();
  assert.equal(ink.layers.size,0);
});

test('invalid surface records and points outside the mesh cannot create floating strokes',()=>{
  const {mesh,stroke}=fixture();
  for(const invalid of [{faces:[]},{faces:[1.5]},{surface:'invalid'},{boardId:'other'},{line:'dashed'}]){
    assert.throws(()=>schema.savedItem({...stroke,...invalid}));
  }
  assert.equal(surfacePatch(mesh,{...stroke,points:[[0,0,.2]]}),null);
  assert.equal(surfacePatch(mesh,{...stroke,faces:[50000]}),null);
});
