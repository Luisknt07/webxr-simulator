import test from 'node:test';
import assert from 'node:assert/strict';
import tour from '../../packages/project-model/shared/panorama-tour.cjs';
import {validateDocument} from '../../apps/api/server/validation.js';
import studio from '../../packages/project-model/shared/studio-document.js';

const route = [
  {asset:'stop-a', title:'Entrada'},
  {asset:'stop-b', title:'Patio',heading:178,yaw:-175,pitch:-18}
];
const project = () => ({
  format:'hello-webxr-editor',version:1,rooms:{},
  imports:[{id:'stop-a',path:'ruta/entrada.JPEG'},{id:'stop-b',path:'patio.webp'}],
  studio:{version:1,environments:[
    {roomId:'hall',features:{tour360:false},tour360:route},
    {roomId:'sound'}
  ]}
});

test('the museum route visits each original panorama and wraps both ways',()=>{
  assert.deepEqual(tour.gallery.map(stop=>stop.room),[4,5,6,7,8,9]);
  assert.deepEqual(tour.gallery.map(stop=>stop.id),studio.ROOM_IDS.slice(4));
  for (const n of [2,6,tour.limit]) {
    assert.equal(tour.link(0,-1,n),n-1);
    assert.equal(tour.link(n-1,1,n),0);
    for(let i=0;i<n;i++)assert.equal(tour.link(tour.link(i,1,n),-1,n),i);
  }
});
test('equirectangular hotspots account for poles, heading and the longitude seam',()=>{
  assert.deepEqual(tour.point(.5,.5),{yaw:0,pitch:0});
  assert.deepEqual(tour.point(.75,.75),{yaw:90,pitch:-45});
  assert.equal(tour.point(0,0).pitch,75);
  assert.equal(tour.point(1,1).pitch,-75);
  assert.equal(tour.offset(-175-178),7);
  assert.equal(tour.offset(179+177),-4);
});
test('a disabled route survives save and reload without affecting another level',()=>{
  const normalized=validateDocument(project(),x=>x);
  const [hall,sound]=normalized.studio.environments;
  assert.deepEqual(hall.tour360,[{...route[0],heading:0,yaw:12,pitch:-10},route[1]]);
  assert.equal(hall.features.tour360,false);
  assert.equal(sound.tour360,undefined);
  assert.deepEqual(validateDocument(normalized,x=>x).studio.environments,normalized.studio.environments);
});
test('the server rejects missing photos and incompatible imported files',()=>{
  for(const path of [null,'model.glb','music.ogg','cover.jpg.svg']){
    const data=project();
    if(path)data.imports[1].path=path;
    else data.imports.pop();
    assert.throws(()=>validateDocument(data,x=>x),/imagen del recorrido/);
  }
});
test('only valid photos and finite, bounded project stops are allowed',()=>{
  for(const size of [[1024,512],[4096,2048]])tour.checkSize(...size);
  for(const size of [[0,0],[1200,800],[1800,1800]])assert.throws(()=>tour.checkSize(...size),/2:1/);
  for(const value of [[],route.slice(0,1),Array(tour.limit+1).fill(route[0])])assert.throws(()=>tour.normalize(value));
  for(const invalid of [{asset:'https://example.test/scene.jpg'},{title:' '},{pitch:76},{yaw:-181},{heading:NaN}]){
    assert.throws(()=>tour.normalize([route[0],{...route[1],...invalid}]));
  }
});
