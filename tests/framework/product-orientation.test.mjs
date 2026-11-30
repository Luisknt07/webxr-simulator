import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),T=require('three'),file=path.resolve('tests/legacy/test-conveyor-mechanisms.js'),source=fs.readFileSync(file,'utf8');
const {setup,capture,restore}=new Function('require','__dirname',source.slice(0,source.indexOf('async function run()'))+'\nreturn{setup,capture:checkpoint.captureSimulation,restore:checkpoint.restoreSimulation};')(createRequire(file),path.dirname(file));
const up=p=>new T.Vector3(0,1,0).transformDirection(p.object.matrixWorld),center=p=>p.bounds.getCenter(new T.Vector3()).applyMatrix4(p.object.matrixWorld);
function fixture(){const f=setup(),object=f.document.addPrefab('hall','product','bottle');f.document.setTransform(object,{position:[0,1.4,0]});f.runtime.start('hall');const p=f.runtime.products.get(object),hand=new T.Group();hand.userData.isDesktop=true;hand.position.set(0,1.5,.35);f.scene.add(hand);f.ctx.desktopController=hand;return{...f,p,hand,object};}
test('desktop recovers the original pose after a real fall, supports wheel rotation and R without stealing form input',()=>{
 const f=fixture(),r=f.runtime;try{
  const scale=f.object.getWorldScale(new T.Vector3()),q=new T.Quaternion().setFromAxisAngle(new T.Vector3(0,0,1),Math.PI/2);r.setProductMatrix(f.p,new T.Matrix4().compose(new T.Vector3(0,.25,0),q,scale));r.manualProducts.fall(f.p);for(let i=0;i<120;i++)r.execute(1/60);assert(Math.abs(up(f.p).y)<.4);
  // Checkpointing a fallen product must not replace its original orientation.
  restore(r,JSON.parse(JSON.stringify(capture(r))),{reuse:true});f.p=r.products.get(f.object);assert(r.pickupProduct(f.p,f.hand));assert(up(f.p).y>.9999,JSON.stringify({up:up(f.p),rest:f.p.restMatrix&&f.p.restMatrix.elements,bounds:f.p.bounds.clone().applyMatrix4(f.object.matrixWorld),blocked:f.ctx.collisionWorld.testBox(f.p.bounds.clone().applyMatrix4(f.object.matrixWorld),r.productCollisionOptions(f.p,f.hand))}));assert(f.object.getWorldScale(new T.Vector3()).distanceTo(scale)<1e-6);assert(!r.manualProducts.rigidWorld.bodies.has(f.p));assert(!f.p.freeMotion);
  r.setProductMatrix(f.p,f.object.matrixWorld.clone().setPosition(new T.Vector3(0,1.4,0)));f.p.holdMatrix=f.object.matrixWorld.clone();const before=center(f.p);assert(r.handleProductWheel({deltaY:160,altKey:true}));assert(up(f.p).y<.9);assert(center(f.p).distanceTo(before)<1e-6);
  assert.equal(r.handleProductKey({code:'KeyR',target:{tagName:'INPUT'}}),false);assert(up(f.p).y<.9);assert(r.handleProductKey({code:'KeyR'}));assert(up(f.p).y>.9999);assert.equal(r.handleProductKey({code:'KeyR',ctrlKey:true}),false);
  r.releaseProduct(f.p,true);assert.equal(r.handleProductKey({code:'KeyR'}),false);
 }finally{r.stop();}
});
test('a real wall obstructs reset/rotation rather than allowing penetration',()=>{
 const f=fixture(),r=f.runtime;try{
  const wall=new T.Mesh(new T.BoxBufferGeometry(.1,2,2),new T.MeshBasicMaterial());wall.position.set(.1,1.1,0);f.root.add(wall);f.ctx.collisionWorld.invalidate(wall);r.setProductMatrix(f.p,f.object.matrixWorld.clone().setPosition(new T.Vector3(-.2,1.1,0)));assert(r.pickupProduct(f.p,f.hand));assert(r.handleProductWheel({deltaY:200,altKey:true}));const options=r.productCollisionOptions(f.p,f.hand);assert(!f.ctx.collisionWorld.testBox(f.p.bounds.clone().applyMatrix4(f.object.matrixWorld),options));assert(r.handleProductKey({code:'KeyR'}));assert(!f.ctx.collisionWorld.testBox(f.p.bounds.clone().applyMatrix4(f.object.matrixWorld),options));
 }finally{r.stop();}
});
test('an off-pivot external bottle with its long axis X packs vertically using its configured physical axis',async()=>{
 const f=setup(),r=f.runtime;try{
  const geometry=new T.CylinderBufferGeometry(.0375,.0375,.18,12).rotateZ(-Math.PI/2),content=new T.Group(),mesh=new T.Mesh(geometry,new T.MeshBasicMaterial());mesh.position.set(.22,.1,0);content.add(mesh);f.document.assetLibrary={instantiate:async()=>content.clone()};const object=await f.document.addAsset('hall',{type:'model',importId:'qa-local-x-bottle'}),box=f.document.addPrefab('hall','product','tote');
  f.document.setBehaviors(object,[{type:'product',productType:'bottle',mass:.35,physicsProfile:'bottle',physicsAxis:'x'}]);f.document.setTransform(object,{position:[0,1,0]});f.document.setBehaviors(box,f.document.getBehaviors(box).map(c=>c.type==='product'?{...c,packingEnabled:true}:c));f.document.setTransform(box,{position:[0,.4,0]});r.start('hall');const p=r.products.get(object),container=r.products.get(box),hand=new T.Group();f.scene.add(hand);assert(r.pickupProduct(p,hand));const wanted=container.bounds.getCenter(new T.Vector3()).applyMatrix4(box.matrixWorld);wanted.y=container.bounds.clone().applyMatrix4(box.matrixWorld).max.y+.04;const matrix=object.matrixWorld.clone();matrix.setPosition(new T.Vector3().setFromMatrixPosition(matrix).add(wanted.sub(center(p))));r.setProductMatrix(p,matrix);
  const plan=r.manualProducts.packPlan(p);assert(plan);assert(new T.Vector3(1,0,0).transformDirection(plan.matrix).y>.9999);assert(r.releaseProduct(p));assert.equal(p.packedInto,container);assert(new T.Vector3(1,0,0).transformDirection(object.matrixWorld).y>.9999);assert.equal(object.children[0].children[0].geometry,geometry);assert(container.packing.inner.containsBox(container.packing.items.get(p).bounds));
 }finally{r.stop();}
});
