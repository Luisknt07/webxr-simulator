import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),THREE=require('three');
const source=fs.readFileSync(new URL('../../packages/tools/collaboration/src/WorkshopBrowserSurface.js',import.meta.url),'utf8').replace(/^import .*;\r?\n/gm,'').replace('export default class','class');
const Surface=new Function('THREE','schema',source+'\nreturn WorkshopBrowserSurface;')(THREE,require('../../packages/tools/collaboration/shared/workshop.cjs'));
test('a projected monitor maps screen and interior points at 90 degree world rotation, oblique views and mobile sizes',()=>{
 const surface=new Surface({},{});surface.root={style:{}};const panel=new THREE.Object3D();panel.position.set(-8.5,1.6,.7);panel.rotation.y=Math.PI/2;panel.updateMatrixWorld(true);
 for(const [width,height,eye]of [[1582,848,[-5.8,1.6,.7]],[1582,848,[-5.8,2,1.8]],[390,844,[-4.5,1.8,-.3]]]){
  const camera=new THREE.PerspectiveCamera(60,width/height,.01,100);camera.position.fromArray(eye);camera.lookAt(panel.position);camera.updateMatrixWorld(true);camera.matrixWorldInverse.getInverse(camera.matrixWorld);assert(surface.project(panel,camera,{width,height}));
  const css=new THREE.Matrix4().fromArray(surface.root.style.transform.slice(9,-1).split(',').map(Number));
  for(const [x,y]of [[0,0],[1024,0],[1024,576],[0,576],[512,288],[300,126]]){const p=new THREE.Vector4(x,y,0,1).applyMatrix4(css),world=new THREE.Vector3((x/1024-.5)*2.4,(.5-y/576)*1.35,.003).applyMatrix4(panel.matrixWorld).project(camera);assert(Math.abs(p.x/p.w-(world.x*.5+.5)*width)<.0001);assert(Math.abs(p.y/p.w-(.5-world.y*.5)*height)<.0001);}
 }
});
test('a hidden or edge-on monitor produces no invalid CSS transformation',()=>{
 const surface=new Surface({},{});surface.root={style:{}};const panel=new THREE.Object3D(),camera=new THREE.PerspectiveCamera(60,1,.1,100);panel.position.z=2;panel.updateMatrixWorld(true);camera.updateMatrixWorld(true);assert.equal(surface.project(panel,camera,{width:800,height:800}),false);panel.position.set(-.003,0,-2);panel.rotation.y=Math.PI/2;panel.updateMatrixWorld(true);assert.equal(surface.project(panel,camera,{width:800,height:800}),false);assert.equal(surface.root.style.transform,undefined);
});
