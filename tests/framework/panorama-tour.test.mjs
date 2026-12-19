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

function connected(){
  const rows=tour.editable([...route,{asset:'stop-a',title:'Vestíbulo'}]);
  rows[0].points=[
    {kind:'link',title:'Puerta',to:rows[1].id,yaw:12.3,pitch:-17.5,turn:23,arrival:{yaw:-171.5,pitch:5.2}},
    {kind:'link',title:'Escalera',to:rows[2].id,yaw:-14,pitch:-10},
    {kind:'info',title:'Plano',body:'Planta baja',image:'stop-a',audio:'guide',url:'https://example.org/map',yaw:56,pitch:5}
  ];
  return rows;
}
test('links retain the view, heading and entrance after reordering identical files and removing a stop',()=>{
  const rows=connected();
  const [start,patio,hall]=rows;
  const moved=tour.normalize([start,hall,patio]);
  const pins=tour.resolve(moved,0);
  assert.deepEqual(pins.map(p=>p.target),[2,1,undefined]);
  assert.deepEqual(pins[0].arrival,{yaw:-171.5,pitch:5.2});
  tour.remove(moved,2);
  assert.deepEqual(tour.resolve(moved,0).map(p=>p.title),['Escalera','Plano']);
  assert.doesNotThrow(()=>tour.normalize(moved));
});
test('editing legacy routes adds stable ids without rewriting the source document',()=>{
  const rows=tour.editable(tour.normalize(route));
  assert.equal(route[0].points,undefined);
  assert.notEqual(rows[0].id,rows[1].id);
  assert.equal(tour.resolve(rows,1)[0].target,0);
  assert.equal(tour.resolve(rows,1)[0].yaw,-175);
  assert.deepEqual(tour.editable(rows),rows);
});
test('saved cards keep local image and audio links and reject absent or mismatched assets',()=>{
  const data=project();
  data.studio.environments[0].tour360=connected();
  assert.throws(()=>validateDocument(data,x=>x),/Plano/);
  data.imports.push({id:'guide',path:'narracion.mp3'});
  const saved=validateDocument(data,x=>x);
  assert.deepEqual(saved.studio.environments[0].tour360[0].points,connected()[0].points);
  data.imports[2].path='guia.jpg';
  assert.throws(()=>validateDocument(data,x=>x),/Plano/);
});
test('bad destinations, untrusted schemes, impossible views and unsupported card types fail validation',()=>{
  const rows=connected();
  for(const patch of [{to:rows[0].id},{to:'missing'},{arrival:{yaw:-181,pitch:0}},{pitch:Infinity},{turn:400}]){
    const invalid=connected();Object.assign(invalid[0].points[0],patch);
    assert.throws(()=>tour.normalize(invalid));
  }
  for(const patch of [{kind:'embed'},{url:'javascript:alert(1)'},{url:'data:text/html,123'},{url:'https://name@example.org/'},{kind:'video'},{body:'x'.repeat(1401)}]){
    const invalid=connected();Object.assign(invalid[0].points[2],patch);
    assert.throws(()=>tour.normalize(invalid));
  }
  rows[1].id=rows[2].id;
  assert.throws(()=>tour.normalize(rows));
});
test('photo, label, audio script, video and web cards work without automatic links',()=>{
  const rows=connected();
  rows[2].points=['image','video','audio','label','web'].map(kind=>({kind,title:kind,yaw:0,pitch:-5,
    ...({image:{image:'stop-a'},video:{video:'clip'},audio:{body:'Bienvenidos'},web:{url:'https://example.org/'}}[kind]||{})}));
  const normalized=tour.normalize(rows);
  assert.deepEqual(tour.resolve(normalized,2).map(p=>p.kind),['image','video','audio','label','web']);
  tour.validateFiles(normalized,new Map([['stop-a','a.jpg'],['stop-b','b.png'],['guide','guide.m4a'],['clip','movie.webm']]));
});

test('each stop can override 3D ambience and headset comfort without changing its neighbors',()=>{
  const data=project(),stops=structuredClone(route);
  data.studio.environments[0].tour360=stops;
  data.imports.push({id:'surf',path:'audio/waves.ogg'});
  const origin={yaw:78,pitch:-23};
  stops[0].ambience={source:'file',asset:'surf',origin,volume:.44,rate:.85,loop:false};
  stops[0].xr={distance:.5,gaze:2,size:1.25,keepHeading:true,labels:'focus'};
  const [a,b]=validateDocument(data,x=>x).studio.environments[0].tour360;
  assert.deepEqual(a.xr,stops[0].xr);
  assert.deepEqual(a.ambience,stops[0].ambience);
  assert.deepEqual(tour.audioTrack(a.ambience),{ambientSound:'surf',ambientVolume:.44,ambientLoop:false,ambientRate:.85,origin});
  assert.equal(tour.audioTrack(b.ambience),null);
  assert.equal(tour.immersive(b.xr).gaze,0);
  assert.equal(tour.audioTrack({source:'forest'}).ambientSound,'ogg/forest.ogg');
  assert.equal(tour.audioTrack({source:'off'}).ambientPreset,'off');
  data.imports[2].path='poster.jpg';
  assert.throws(()=>validateDocument(data,x=>x),/audio ambiental/);
  data.imports.pop();
  assert.throws(()=>validateDocument(data,x=>x),/audio ambiental/);
});

test('reject invalid XR ranges, direction, remote audio and invalid volumes',()=>{
  for(const xr of [null,{labels:'never'},{size:8},{distance:.1},{gaze:.1},{gaze:6}]){
    assert.throws(()=>tour.normalize([{...route[0],xr},route[1]]));
  }
  for(const ambience of [{source:'wind',volume:1.2},{source:'file',asset:'https://example.org/a.ogg'},
    {source:'birds',origin:{yaw:181,pitch:0}},{source:'__proto__'},{source:'wind',rate:0}]){
    assert.throws(()=>tour.normalize([{...route[0],ambience},route[1]]));
  }
});
