import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import Surface from '../../packages/tools/collaboration/src/WorkshopBrowserSurface.js';

function monitor() {
 const surface=new Surface({ctx:{}},{}),screen={root:{style:{}}};
 const panel=new THREE.Mesh(new THREE.PlaneBufferGeometry(2.4,1.35));
 const entry={node:{userData:{browserPanel:panel}}};
 function project(camera,rect) {
  camera.updateMatrixWorld(true);
  surface.eye.setFromMatrixPosition(camera.matrixWorld);
  surface.viewProjection.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse);
  return surface.project(entry,screen,rect,0,()=>[]);
 }
 return {panel,screen,project};
}
test('a projected monitor maps screen and interior points at 90 degree world rotation, oblique views and mobile sizes',()=>{
 const {panel,project}=monitor();panel.position.set(-8.5,1.6,.7);panel.rotation.y=Math.PI/2;
 for(const [width,height,eye]of [[1582,848,[-5.8,1.6,.7]],[1582,848,[-5.8,2,1.8]],[390,844,[-4.5,1.8,-.3]]]){
  const camera=new THREE.PerspectiveCamera(60,width/height,.01,100);camera.position.fromArray(eye);camera.lookAt(panel.position);
  const projection=project(camera,{width,height});assert(projection);
  const css=new THREE.Matrix4().fromArray(projection.transform.slice(9,-1).split(',').map(Number));
  for(const [x,y]of [[0,0],[1024,0],[1024,576],[0,576],[512,288],[300,126]]){const p=new THREE.Vector4(x,y,0,1).applyMatrix4(css),world=new THREE.Vector3((x/1024-.5)*2.4,(.5-y/576)*1.35,0).applyMatrix4(panel.matrixWorld).project(camera);assert(Math.abs(p.x/p.w-(world.x*.5+.5)*width)<.0001);assert(Math.abs(p.y/p.w-(.5-world.y*.5)*height)<.0001);}
 }
});
test('a hidden or edge-on monitor produces no invalid CSS transformation',()=>{
 const {panel,screen,project}=monitor(),camera=new THREE.PerspectiveCamera(60,1,.1,100),rect={width:800,height:800};
 panel.position.z=2;assert.equal(project(camera,rect),null);
 // Exactly edge-on, avoiding floating-point drift from cos(PI / 2).
 panel.matrixAutoUpdate=false;
 panel.matrix.set(0,0,1,0, 0,1,0,0, -1,0,0,-2, 0,0,0,1);
 assert.equal(project(camera,rect),null);
 assert.equal(screen.root.style.transform,undefined);
});
