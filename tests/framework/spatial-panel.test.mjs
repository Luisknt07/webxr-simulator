import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import Monitor from '../../modules/logistica-industrial/functions/almacenamiento/runtime/LineMonitorSystem.js';
const require=createRequire(import.meta.url),T=require('three'),panel=require('../../packages/render-three/src/SpatialPanel.cjs');
const document = {createElement:()=>({getContext:()=>({fillRect(){},fillText(){}})})};
test('rounded spatial surfaces retain the full screen UVs for existing mouse and XR actions',()=>{
 const geometry=panel.geometry(2.4,1.35,.075),mesh=new T.Mesh(geometry,panel.material(null)),ray=new T.Raycaster();mesh.updateMatrixWorld(true);
 for(const [u,v]of [[.5,.5],[.1,.9],[.92,.12]]){ray.set(new T.Vector3((u-.5)*2.4,(v-.5)*1.35,1),new T.Vector3(0,0,-1));const hit=ray.intersectObject(mesh)[0];assert(hit);assert(Math.abs(hit.uv.x-u)<1e-6);assert(Math.abs(hit.uv.y-v)<1e-6);}
 ray.set(new T.Vector3(-1.199,.674,1),new T.Vector3(0,0,-1));assert.equal(ray.intersectObject(mesh).length,0,'Rounded corners do not leave a rectangular opaque or clickable rim.');
 assert(mesh.material.transparent&&mesh.material.depthTest&&!mesh.material.depthWrite);assert(geometry.index.count/3<100);geometry.dispose();mesh.material.dispose();
});

test('a monitor primitive wrapped in a document group loses its shell temporarily and restores its authored material',()=>{
 const owner=new T.Group(),authored=new T.MeshStandardMaterial({color:'#123456'}),shell=new T.Mesh(new T.BoxBufferGeometry(),authored);
 owner.userData={editorId:'monitor',editorDescriptor:{type:'box'}};owner.add(shell);const originalVisible=authored.visible,sys=new Monitor({document},{},{}),entry=sys.create(owner,{title:'Monitor'}),hidden=shell.material;let retired=0;hidden.addEventListener('dispose',()=>retired++);
 assert.equal(entry.shell,shell);assert(!hidden.visible);assert.equal(authored.visible,originalVisible);assert(owner.visible);assert(hidden.color.equals(authored.color));assert.equal(entry.plane.geometry.type,'ShapeBufferGeometry');
 entry.bar.setMode('closed');
 assert(entry.bar.planes.every(strip => strip.parent === owner));
 sys.remove(owner);
 assert.equal(shell.material,authored);assert.equal(shell.material.visible,originalVisible);assert.equal(retired,1);assert.deepEqual(owner.children,[shell]);shell.geometry.dispose();authored.dispose();
});

test('old saved rooms retire the generated ceiling stays without changing authored visibility or unrelated parts',()=>{
 const owner=new T.Group(),stay=new T.Group(),custom=new T.Group(),material=new T.MeshBasicMaterial(),geometry=new T.BoxBufferGeometry();owner.name='Supervisión · dashboard de recepción y producción';owner.userData={editorId:'screen',editorRoom:'hall'};stay.name='Supervisión · tirante de techo del monitor';stay.userData.editorDescriptor={type:'box'};stay.add(new T.Mesh(geometry,material));custom.name='Mi soporte personalizado';let invalidations=0;
 const sys=new Monitor({document,collisionWorld:{invalidate(){invalidations++;}}},{getObjects:()=>[owner,stay,custom]},{});sys.create(owner,{});assert(stay.visible);assert(!material.visible);assert(stay.userData.editorNonCollidable);assert.equal(custom.userData.editorNonCollidable,undefined);sys.remove(owner);assert(material.visible);assert.equal(stay.userData.editorNonCollidable,undefined);assert.equal(invalidations,2);geometry.dispose();material.dispose();
});

test('portable board closes in place without a restore strip at the world origin',()=>{
 const room=new T.Group(),frame=new T.Group(),face=new T.Mesh();
 room.add(frame);frame.position.set(1,1.6,2);frame.add(face);
 const bar=new panel.SpatialPanelBar({document,frame,faces:[face],title:'Pizarra',width:.96,height:.146,y:.825});
 bar.restoreAtMount=false;
 try{
  bar.setMode('minimized');
  assert(!face.visible && bar.planes[0].visible);
  bar.setMode('closed');bar.setView(false,true);bar.setView(true,true);
  assert(!face.visible && !bar.planes[0].visible);
  assert.equal(bar.planes[0].parent,frame);
  assert.ok(bar.planes[0].getWorldPosition(new T.Vector3()).y>1.6);
  bar.setMode('open');
  assert(face.visible && bar.planes[0].visible);
 }finally{bar.dispose();face.geometry.dispose();face.material.dispose();}
});
