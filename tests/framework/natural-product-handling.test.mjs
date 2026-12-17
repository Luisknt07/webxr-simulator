import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),file=path.resolve('tests/legacy/test-conveyor-mechanisms.js'),source=fs.readFileSync(file,'utf8'),{setup}=new Function('require','__dirname',source.slice(0,source.indexOf('async function run()'))+'\nreturn{setup};')(createRequire(file),path.dirname(file));
const T=require('three');
function fixture(spec={}){
 const f=setup(),object=f.document.addPrefab('hall','product',spec.variant||'box-small'),config=f.document.getBehaviors(object).find(c=>c.type==='product');f.document.setBehaviors(object,[{...config,mass:2,width:.3,depth:.3,height:.22,...spec}]);f.document.setTransform(object,{position:[0,1,0]});f.ctx.vrMode=true;f.ctx.camera=new T.PerspectiveCamera();f.ctx.camera.position.set(0,1.6,1);f.scene.add(f.ctx.camera);f.ctx.raycontrol.controllers=[];f.ctx.raycontrol.enabled=true;f.ctx.raycontrol.selectionEntries=()=>[];
 const hand=(side,x)=>{const controller=new T.Group(),grip=new T.Group();f.scene.add(controller,grip);controller.userData.gripObject=grip;const data={controller,inputSource:{handedness:side},enabled:true,desktop:false,active:false};f.ctx.raycontrol.controllers.push(data);const pose=(position,rotation=new T.Quaternion())=>{controller.position.fromArray(position);controller.quaternion.copy(rotation);grip.position.fromArray(position);grip.quaternion.copy(rotation);f.scene.updateMatrixWorld(true);};pose([x,1.1,0]);return{controller,grip,data,pose,down:()=>controller.dispatchEvent({type:'squeezestart'}),up:()=>controller.dispatchEvent({type:'squeezeend'})};};
 const left=hand('left',-.16),right=hand('right',.16);f.runtime.start('hall');f.runtime.bindProductGrip(left.data);f.runtime.bindProductGrip(right.data);const product=f.runtime.products.get(object),tick=(seconds=1/60)=>{for(let i=0;i<seconds*60;i++){f.scene.updateMatrixWorld(true);f.runtime.execute(1/60);}};return{...f,object,product,left,right,tick,close:()=>f.runtime.stop()};
}

test('hand contact uses metric dimensions, the actual walls of open cartons and the round sides of bottles',()=>{
 const f=fixture();
 try{
  const {manualProducts:manual}=f.runtime,p=f.product;
  const contact=(x,y,z)=>{
   const object=new T.Group(),bounds=new T.Box3(new T.Vector3(),new T.Vector3(x,y,z));
   return manual.handContact({...p,object,bounds,scale:new T.Vector3(1,1,1)});
  };
  assert.equal(contact(.03,.04,.025).profile,'pinch');
  assert.equal(contact(.18,.01,.14).profile,'plate');
  assert.equal(contact(.25,.035,.04).profile,'stick');
  assert.equal(manual.handContact(p).profile,'generic');
  for(const sign of [-1,1]){
   const side=sign===1?'max':'min',position=p.bounds.getCenter(new T.Vector3());
   position.x=p.bounds[side].x;
   const aim=p.object.localToWorld(position.clone()).add(new T.Vector3(sign*.012,0,0));
   const {support}=manual.handContact(p,new T.Matrix4().setPosition(aim));
   assert.equal(support.normal.x,sign);assert(support.point.distanceTo(position)<1e-6);
  }
  p.classification={...p.classification,productType:'bottle'};
  assert.equal(manual.handContact(p).shape,'cylinder');
  assert.equal(manual.handContact(p).profile,'pole');
  p.packing={inner:p.bounds.clone().expandByScalar(-.02),closed:false};
  const center=p.bounds.getCenter(new T.Vector3()),walls=manual.handContact(p).contactBoxes;
  assert.equal(walls.length,5);assert(walls.every(box=>!box.containsPoint(center)));
  p.packing=null;
 }finally{f.close();}
});

test('controller grip picks by actual hand contact with no ray hit and follows wrist rotation without scaling',()=>{
 const f=fixture();try{f.left.controller.lookAt(0,1,5);f.left.down();assert.equal(f.product.heldBy,f.left.controller);const start=f.object.matrixWorld.clone(),scale=f.object.getWorldScale(new T.Vector3());f.left.pose([-.16,1.35,0],new T.Quaternion().setFromAxisAngle(new T.Vector3(0,1,0),Math.PI/2));for(let i=0;i<4;i++)f.tick();assert(f.object.getWorldQuaternion(new T.Quaternion()).angleTo(new T.Quaternion())>1);assert(f.object.getWorldPosition(new T.Vector3()).y>1.2);assert(f.object.getWorldScale(new T.Vector3()).distanceTo(scale)<1e-6);assert(!f.object.matrixWorld.equals(start));}finally{f.close();}
});
test('VR rays cannot retrieve remote cargo and loaded pallets or oversized masses are never hand-lifted',()=>{
 for(const spec of [{mass:35},{variant:'pallet-loaded',productType:'pallet',loadMode:'pallet',units:4,mass:33,width:1.2,depth:.8,height:.72}]){const f=fixture(spec);try{assert.equal(f.runtime.pickupProduct(f.product,f.left.controller,'squeeze'),false);assert.equal(f.product.heldBy,null);}finally{f.close();}}
 const f=fixture();try{f.left.pose([0,1.1,2]);assert.equal(f.product.stateEntry.state.isSelectable({distance:2},f.left.controller),false);f.left.down();assert.equal(f.product.heldBy,null);}finally{f.close();}
});
test('a heavy box stays on its support until both hands close; a two-hand rotation never stretches it',()=>{
 const f=fixture({mass:12,width:.5});try{f.left.pose([-.26,1.1,0]);f.right.pose([.26,1.1,0]);const initial=f.object.matrixWorld.clone();f.left.down();assert.equal(f.product.heldBy,null);assert(f.object.matrixWorld.equals(initial));f.right.down();assert.equal(f.product.directGrips.size,2);const scale=f.object.getWorldScale(new T.Vector3());f.left.pose([0,1.35,.26]);f.right.pose([0,1.35,-.26]);for(let i=0;i<5;i++)f.tick();assert(f.object.getWorldQuaternion(new T.Quaternion()).angleTo(new T.Quaternion())>1);assert(f.object.getWorldScale(new T.Vector3()).distanceTo(scale)<1e-6);f.left.up();assert.equal(f.product.heldBy,null);assert(!f.runtime.held.size);assert(f.product.freeMotion);}finally{f.close();}
});
test('a light box transfers to its remaining hand without jumping, then falls progressively and rests on the real floor',()=>{
 const f=fixture();try{f.left.down();f.right.down();assert.equal(f.product.directGrips.size,2);const before=f.object.matrixWorld.clone();f.left.up();assert.equal(f.product.heldBy,f.right.controller);f.tick();assert(new T.Vector3().setFromMatrixPosition(before).distanceTo(f.object.getWorldPosition(new T.Vector3()))<.003);f.right.up();const y=f.object.position.y;assert(y>.8);f.tick();assert(f.object.position.y<y&&f.object.position.y>y-.02);f.tick(2);const box=f.product.bounds.clone().applyMatrix4(f.object.matrixWorld);assert(Math.abs(box.min.y)<.01,box.min.y);assert.equal(f.product.freeMotion,null);}finally{f.close();}
});
test('swept contact prevents a rotated hand-held box from crossing a solid obstacle',()=>{
 const f=fixture();try{const wall=new T.Mesh(new T.BoxBufferGeometry(.08,3,3),new T.MeshBasicMaterial());wall.position.set(.6,1,0);f.root.add(wall);f.ctx.collisionWorld.invalidate(wall);f.left.down();f.left.pose([1.2,1.1,0],new T.Quaternion().setFromAxisAngle(new T.Vector3(0,1,0),.8));for(let i=0;i<30;i++)f.tick();const box=f.product.bounds.clone().applyMatrix4(f.object.matrixWorld);assert(box.max.x<=.565,box.max.x);assert(!f.ctx.collisionWorld.testBox(box,{ignore:[f.object,f.left.controller]}));}finally{f.close();}
});
test('cancelling the first hand or losing tracked pose cannot leave a latent two-hand pickup',()=>{
 const f=fixture({mass:12,width:.5});try{f.left.pose([-.26,1.1,0]);f.right.pose([.26,1.1,0]);f.left.down();f.left.up();assert.equal(f.runtime.manualProducts.pending.size,0);f.right.down();assert.equal(f.product.heldBy,null);}finally{f.close();}
});

test('a tracked grip slides along a wall while pressed against it, then withdraws and releases',()=>{
 const f=fixture();
 try{
  const wall=new T.Mesh(new T.BoxBufferGeometry(.05,2,2),new T.MeshBasicMaterial());
  wall.position.set(.55,1.2,0);f.root.add(wall);f.ctx.collisionWorld.invalidate(wall);
  f.left.down();
  f.left.pose([.7,1.1,0]);f.tick(.25);
  const atWall=f.object.getWorldPosition(new T.Vector3());
  assert(atWall.x>.3 && atWall.x<.53);
  const tilt=new T.Quaternion().setFromAxisAngle(new T.Vector3(0,0,1),.15);
  f.left.pose([.7,1.43,.16],tilt);f.tick(.25);
  const slid=f.object.getWorldPosition(new T.Vector3());
  assert(slid.y-atWall.y>.29 && slid.z-atWall.z>.15,'A blocked wrist turn must still allow motion parallel to the surface.');
  assert(f.product.bounds.clone().applyMatrix4(f.object.matrixWorld).max.x<.529);
  f.left.pose([-.16,1.43,.16],tilt);f.tick(.25);
  assert(f.object.position.x<.04);
  assert(f.object.getWorldQuaternion(new T.Quaternion()).angleTo(tilt)<.001);
  assert.equal(f.product.heldBy,f.left.controller);
  f.left.up();assert.equal(f.product.heldBy,null);
 }finally{f.close();}
});

test('a tracked whole-hand grasp is contact based, cancels tracking loss and requires fresh open fingers after a menu',()=>{
 const f=fixture();try{f.left.data.inputSource.hand=new Map();f.left.controller.userData.xrHandContact={valid:true,grasping:false};f.tick();f.left.controller.userData.xrHandContact.grasping=true;f.tick();assert.equal(f.product.heldBy,f.left.controller);assert.equal(f.product.holdInput,'grasp');f.ctx.publicDialogOpen=true;f.tick();assert.equal(f.product.heldBy,null);f.ctx.publicDialogOpen=false;f.tick();assert.equal(f.product.heldBy,null);f.left.controller.userData.xrHandContact.grasping=false;f.tick();const pos=f.product.bounds.getCenter(new T.Vector3()).applyMatrix4(f.object.matrixWorld);f.left.pose(pos.toArray());f.left.controller.userData.xrHandContact.grasping=true;f.tick();assert.equal(f.product.heldBy,f.left.controller);f.left.controller.userData.xrHandContact.valid=false;f.tick();assert.equal(f.product.heldBy,null);}finally{f.close();}
});

test('opening a hand after changing from a palm grip to a pinch releases the bottle without a native select event',()=>{
 const f=fixture();
 try{
  f.left.data.inputSource.hand=new Map();
  const contact=f.left.controller.userData.xrHandContact={valid:true, pinchValid:true, pinching:false, grasping:false};
  f.tick();contact.grasping=true;f.tick();
  assert.ok(f.product.heldBy===f.left.controller);
  contact.grasping=false;contact.pinching=true;f.tick();
  assert.equal(f.product.holdInput,'pinch');
  contact.pinching=false;f.tick();
  assert.ok(!f.product.heldBy && !f.runtime.held.size);
 }finally{f.close();}
});

test('a light bottle can pass between adjacent hands at its real width without jumping',()=>{
 const f=fixture({variant:'bottle',productType:'bottle',width:.06,depth:.06,height:.15,mass:.35});
 try{
  const center=f.product.bounds.getCenter(new T.Vector3()).applyMatrix4(f.object.matrixWorld);
  f.left.pose(center.clone().add(new T.Vector3(-.034,0,0)).toArray());
  f.right.pose(center.clone().add(new T.Vector3(.034,0,0)).toArray());
  f.left.down();f.right.down();
  assert.equal(f.product.directGrips?.size,2);
  const before=f.object.getWorldPosition(new T.Vector3());
  f.left.up();f.tick();assert.ok(f.product.heldBy===f.right.controller);
  assert.ok(before.distanceTo(f.object.getWorldPosition(new T.Vector3()))<.001);
  f.right.up();assert.ok(!f.product.heldBy);
 }finally{f.close();}
});

test('cancelling a pending two-hand contact preserves the product already held by that hand',()=>{
 const f=fixture();
 try{
  const handling=f.runtime.manualProducts,otherCarton={};
  handling.pending.set(otherCarton,{controller:f.left.controller,input:'pinch'});
  f.left.down();
  handling.cancelGrabs(f.left.controller,otherCarton);
  assert.equal(handling.pending.size,0);
  assert.ok(f.product.heldBy===f.left.controller);
  f.left.up();assert.ok(!f.product.heldBy);
 }finally{f.close();}
});

test('pinching uses fingertip contact and keeps its anchor while the other fingers curl',()=>{
 const f=fixture();
 try{
  f.left.data.inputSource.hand=new Map();
  const contact=f.left.controller.userData.xrHandContact={valid:true,pinchValid:true,pinching:true,grasping:false};
  const surface=f.product.bounds.getCenter(new T.Vector3());
  surface.x=f.product.bounds.min.x;f.object.localToWorld(surface);
  f.left.pose(surface.clone().add(new T.Vector3(-.06,0,0)).toArray());
  assert.ok(!f.runtime.manualProducts.near(f.product,f.left.controller));
  f.left.pose(surface.clone().add(new T.Vector3(-.008,0,0)).toArray());
  assert.ok(f.runtime.manualProducts.request(f.product,f.left.controller,'pinch'));
  f.tick();const before=f.object.getWorldPosition(new T.Vector3());
  contact.graspMatrix=new T.Matrix4().makeTranslation(surface.x+.09,surface.y,surface.z).toArray();
  contact.grasping=true;f.tick();
  assert.equal(f.product.holdInput,'pinch');
  assert.ok(before.distanceTo(f.object.getWorldPosition(new T.Vector3()))<.001);
 }finally{f.close();}
});

test('losing tracking during a fast movement drops the product without the last hand impulse',()=>{
 const f=fixture();
 try{
  f.left.data.inputSource.hand=new Map();
  const contact=f.left.controller.userData.xrHandContact={valid:true,pinching:false,grasping:false};
  f.tick();contact.grasping=true;f.tick();
  assert.ok(f.product.heldBy===f.left.controller);
  f.left.pose([.05,1.36,.08]);f.tick();
  assert.ok(f.product.directVelocity.length()>.5);
  contact.valid=false;f.tick();
  assert.ok(!f.product.heldBy && f.product.freeMotion);
  assert.ok(Math.hypot(f.product.freeMotion.velocity.x,f.product.freeMotion.velocity.z)<.001);
  assert.ok(f.product.freeMotion.angular.length()<.001);
 }finally{f.close();}
});

test('the empty interior of a rotated open carton cannot be grabbed as if it were a solid face',()=>{
 const f=fixture({variant:'tote',packingEnabled:true,width:.4,depth:.3,height:.25});
 try{
  f.left.data.inputSource.hand=new Map();
  f.left.controller.userData.xrHandContact={valid:true,pinchValid:true,pinching:true};
  const rim=f.product.packing.inner;
  f.document.setTransform(f.object,{rotation:[0,Math.PI/4,0]});
  f.scene.updateMatrixWorld(true);
  const point=rim.getCenter(new T.Vector3());point.x=rim.max.x-.04;
  f.left.pose(f.object.localToWorld(point.clone()).toArray());
  assert.ok(!f.runtime.manualProducts.near(f.product,f.left.controller));
  point.x=rim.max.x;
  f.left.pose(f.object.localToWorld(point).toArray());
  assert.ok(f.runtime.manualProducts.near(f.product,f.left.controller));
 }finally{f.close();}
});
