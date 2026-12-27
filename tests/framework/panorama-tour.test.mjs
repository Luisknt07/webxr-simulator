import test from 'node:test';
import {videoPanorama} from '../../packages/render-three/src/PanoramaTexture.js';
import movies from '../../packages/navigation-ui/LocalVideo.cjs';
import previews from '../../packages/navigation-ui/TourPreviews.cjs';
import behaviors from '../../modules/logistica-industrial/contracts/behaviors.js';
import {museumTour} from '../../modules/turismo/functions/museo/TourStops.js';
import assert from 'node:assert/strict';
import TourMapCanvas from '../../packages/navigation-ui/TourMapCanvas.cjs';
import geo from '../../packages/project-model/shared/panorama-geo.cjs';
import tour from '../../packages/project-model/shared/panorama-tour.cjs';
import {validateDocument} from '../../apps/api/server/validation.js';
import studio from '../../packages/project-model/shared/studio-document.js';

test('Tour design survives asset validation, round trips and copying without sharing styles',()=>{
  const doc=project(),rows=tour.editable(route);
  const design={marker:'arrow',accent:'#9a1831',tray:'round',captions:'focus',size:76};
  Object.assign(rows[0],{appearance:design,cover:'front'});
  rows[0].points[0].marker='photo';
  doc.studio.environments[0].tour360=rows;
  doc.imports.push({id:'front',path:'cover.webp'});
  const saved=validateDocument(doc,x=>x).studio.environments[0].tour360;
  assert.deepEqual(saved[0].appearance,design);
  assert.equal(saved[0].cover,'front');
  assert.equal(tour.resolve(saved,0)[0].marker,'photo');
  assert.equal(saved[1].appearance,undefined);
  assert.equal(tour.appearance().marker,'auto');
  assert.equal(tour.appearance().accent,'#8bf5d2');
  tour.appendCopies(saved,saved);
  saved[2].appearance.accent='#000000';
  assert.equal(saved[0].appearance.accent,design.accent);
  assert.equal(saved[2].points[0].to,saved[3].id);
  for(const bad of [null,[],{accent:'url(test)'},{marker:'wrong'},{tray:'x'},{size:-1},{captions:2}]){
    assert.throws(()=>tour.normalize([{...route[0],appearance:bad}]),/diseño/);
  }
  rows[0].points[0].marker='url';
  assert.throws(()=>tour.normalize(rows),/flecha/);
  delete rows[0].points[0].marker;
  doc.imports[2].path='cover.webm';
  assert.throws(()=>validateDocument(doc,x=>x),/portada/);
  doc.imports.pop();
  assert.throws(()=>validateDocument(doc,x=>x),/portada/);
});

test('Previews wrap across the seam, respect pitch, select the arrival and use only project or catalog files',()=>{
  const out=new Uint8Array(4),pixels=new Uint8Array(8*4*4);
  for(let i=0;i<32;i++)pixels[4*i]=i;
  const point=(yaw,pitch)=>{previews.project(pixels,8,4,out,1,1,yaw,pitch);return out[0];};
  assert.equal(point(0,0),20);
  assert.equal(point(180,0),16);
  assert.equal(point(-180,0),16);
  assert.equal(point(-90,0),18);
  assert.equal(point(0,80),4);
  assert.equal(point(0,-80),28);
  const arrival={yaw:14,pitch:38};
  const library={getEntry:id=>({id,name:id+'.jpg'}),getURL:e=>'/local/'+e.id};
  assert.deepEqual(previews.describe(route[1],library,arrival),{url:'/local/stop-b',movie:false,pose:arrival});
  assert.deepEqual(previews.describe({...route[1],cover:'front'},library,arrival),{url:'/local/front'});
  assert.equal(previews.describe({gallery:'panorama2'}).url,'projects/smarttwin/previews/original-panorama2.png');
  assert.equal(previews.describe({url:'https://example.org/test'}),undefined);
  assert.match(previews.describe({sample:'demo-atelier-3dgs'}).url,/atelier-7\.webp$/);
  assert.equal(previews.describe({sample:'../ignored'}),undefined);
  assert.equal(previews.subject({kind:'link',marker:'arrow'},route[1],tour.appearance()),null);
  assert.equal(previews.subject({kind:'link'},route[1],tour.appearance(),route[0]),null);
});

test('Automatic portals and steps share the same zone and project rules',()=>{
  const step={kind:'link'},style=tour.appearance(),room={zone:'Sala'};
  const role=(source,target,point=step)=>previews.access(point,target,style,source);
  assert.equal(role(room,{zone:' sala '}),'step');
  assert.equal(role(room,{zone:'Patio'}),'portal');
  assert.equal(role(route[0],route[1]),'step');
  assert.equal(role(museumTour[0],museumTour[1]),'portal');
  assert.equal(role(room,room,{...step,marker:'photo'}),'portal');
  assert.equal(role(room,{zone:'Patio'},{...step,marker:'arrow'}),'step');
  assert.equal(previews.access({...step,enterLevel:()=>{}},room,{marker:'arrow'},room),'portal');
  assert.equal(role(room,room,{kind:'image'}),'content');
});

test('Rotation is opt-in, validated on the server and preserved by copies',()=>{
  const doc=project();
  const rows=doc.studio.environments[0].tour360=structuredClone(route);
  rows[1].appearance={rotation:-3};
  const saved=validateDocument(doc,x=>x).studio.environments[0].tour360;
  assert.equal(saved[1].appearance.rotation,-3);
  assert.equal(tour.appearance().rotation,undefined);
  const copy=tour.editable(saved);
  tour.appendCopies(copy,copy);
  assert.equal(copy[3].appearance.rotation,-3);
  for(const rotation of [null,'3',9999,Infinity,4.2]){
    rows[1].appearance.rotation=rotation;
    assert.throws(()=>validateDocument(doc,x=>x),rotation===Infinity?/número inválido/:/autorrotación/);
  }
});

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

test('4K and 8K MP4 stops preserve their source and respect the device texture limit',()=>{
  for(const width of [3840,4096,7680,8192]){
    const doc=project(),video={videoWidth:width,videoHeight:width/2};
    doc.studio.environments[0].tour360=[{asset:'stop-a',title:'Vídeo',movie:true}];
    doc.imports[0].path='tour.MP4';
    const [stop]=validateDocument(doc,x=>x).studio.environments[0].tour360;
    assert.equal(stop.movie,true);
    assert.equal(stop.asset,'stop-a');
    assert.equal(movies.resolution(video),(width>4096?'8K':'4K')+' · '+width+' × '+width/2);
    tour.checkSize(width,width/2,width);
    assert.throws(()=>tour.checkSize(width,width/2,width-1),/GPU/);
  }
  assert.throws(()=>tour.checkSize(3840,2160,8192),/2:1/);
});

test('360 textures upload per decoded frame, refresh on seek and stop at disposal',()=>{
  const video=Object.assign(new EventTarget(),{videoWidth:7680,videoHeight:3840,readyState:4,HAVE_CURRENT_DATA:2});
  let next,cancelled,draws=0,seq=0;
  video.requestVideoFrameCallback=fn=>{next=fn;return ++seq;};
  video.cancelVideoFrameCallback=id=>{cancelled=id;};
  const map=videoPanorama(video,{capabilities:{maxTextureSize:8192}},()=>draws++);
  assert.equal(map.image,video);
  const start=map.version;
  map.update();map.update();assert.equal(map.version,start);
  next();map.update();assert.equal(map.version,start+1);
  video.dispatchEvent(new Event('seeked'));assert.equal(draws,2);
  map.dispose();assert.equal(cancelled,seq);
  next();video.dispatchEvent(new Event('seeked'));assert.equal(draws,2);
  delete video.requestVideoFrameCallback;
  const legacy=videoPanorama(video,{capabilities:{maxTextureSize:8192}});
  const first=legacy.version;legacy.update();assert.equal(legacy.version,first+1);
  legacy.dispose();
});

test('A single 360 video station persists, without a link to itself or an implicit image fallback',()=>{
  const doc=project(),stop={asset:'stop-a',title:'Atrio',movie:true};
  doc.studio.environments[0].tour360=[stop];
  doc.imports[0].path='atrium.webm';
  const saved=validateDocument(doc,x=>x).studio.environments[0].tour360;
  assert.equal(saved.length,1);assert.equal(saved[0].movie,true);
  assert.equal(saved[0].points?.length||0,0);
  assert.throws(()=>tour.validateFiles(saved,new Map([['stop-a','image.jpg']])),/vídeo/);
  assert.throws(()=>tour.normalize([{...stop,movie:'yes'}]));
  assert.throws(()=>tour.normalize([{...stop,id:'self',points:[{kind:'link',yaw:0,pitch:0,to:'self'}]}]));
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
  assert.equal(tour.normalize(route.slice(0,1)).length,1);
  assert.deepEqual(tour.resolve(route.slice(0,1),0),[]);
  for(const value of [[],Array(tour.limit+1).fill(route[0])])assert.throws(()=>tour.normalize(value));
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

test('WGS84 stops round-trip with zero and negative coordinates, optional accuracy and north',()=>{
  const data=project(),p={lat:-.218001,lng:-78.511,accuracy:7,bearing:270};
  data.studio.environments[0].tour360=[{...route[0],geo:p},{...route[1],geo:{lat:0,lng:0}}];
  const [a,b]=validateDocument(data,x=>x).studio.environments[0].tour360;
  assert.deepEqual(a.geo,p);assert.deepEqual(b.geo,{lat:0,lng:0});
  assert.equal(geo.nearest([a,b],p).index,0);
  assert.equal(geo.distance(p,a.geo),0);
  for(const patch of [{lat:91},{lat:-91},{lng:181},{lng:-181},{lat:null},{accuracy:-1},{bearing:500}]){
    assert.throws(()=>tour.normalize([{...a,geo:{...p,...patch}},b]));
  }
});
test('map projection wraps the date line and GPS fixes exclude identifying metadata',()=>{
  const p=geo.fix({coords:{latitude:0,longitude:179.999,accuracy:8.1,altitude:2300,speed:2},timestamp:1});
  assert.deepEqual(p,{lat:0,lng:179.999,accuracy:9});
  const q={...p,lng:-179.999};
  assert(Math.abs(geo.distance(p,q)-222.39)<.5);
  assert(geo.bounds([p,q].map(geo.project)).w<.00001);
  for(const point of [p,q,{lat:-23,lng:-45},{lat:80,lng:38}]){
    const recovered=geo.unproject(geo.project(point));
    assert(geo.distance(point,recovered)<.001);
  }
  assert.throws(()=>geo.fix({coords:{latitude:20,longitude:0,accuracy:NaN}}));
  assert.equal(geo.nearest(route,p),undefined);
});

test('a group of nearby stops expands into individual targets and zoom stays under the pointer',()=>{
  const map=new TourMapCanvas(()=>{});
  map.set([{geo:{lat:51.375,lng:6.738}},{geo:{lat:51.51,lng:7.33}}],1);
  const markers=()=>map.markers(map.places.map(p=>map.pixel(p)),17,true);
  map.pins=markers();
  assert.equal(map.pins.length,1);
  assert.equal(map.pins[0].index,1);
  assert.ok(map.expand(1));
  assert.equal(markers().length,2);
  const before=map.point(173,210);
  map.magnify(1,173,210);
  assert(geo.distance(before,map.point(173,210))<.001);
  map.set([{x:0,z:0},{x:1,z:1}],0);
  assert.equal(map.geographic,false);
  map.fix={lat:0,lng:-78.3,accuracy:5};map.locate();
  assert.equal(map.geographic,true);
  map.home();assert.equal(map.geographic,false);
});

test('only the online host can guide participants on the same virtual route and stop IDs',()=>{
  const stops=tour.editable(route);
  const frame={route:'project',index:1,id:stops[1].id,point:0,guide:true};
  const host=tour.presence({...frame,gps:{lat:5,lng:8}},true);
  assert.deepEqual(host,frame);
  assert.equal(tour.presence(frame,false).guide,false);
  const row=(id,value)=>({id,displayName:id,online:true,pose:{panorama:value}});
  const room={hostId:'leader',participants:[row('leader',host),row('me',host),row('p',host),
    row('bad',{...frame,id:'old'}),row('gallery',{...frame,route:'gallery'}),{...row('left',host),online:false}]};
  const peers=tour.group(room,stops,'project','me');
  assert.deepEqual(peers.map(p=>[p.name,p.guide]),[['leader',true],['p',false]]);
  room.authorityOnline=false;
  assert(!tour.group(room,stops,'project','me').some(p=>p.guide));
  for(const patch of [{index:48},{route:'bad'},{index:1.1},{point:-1},{id:'..'}]){
    assert.throws(()=>tour.presence({...frame,...patch},true));
  }
});

test('bundled stops are editable project data with closed media references and no duplicate uploads',()=>{
  const source=JSON.stringify(museumTour);
  const doc=project();
  doc.imports=[];
  const route=tour.galleryRoute(museumTour);
  assert.equal(route.length,6);
  assert.deepEqual(route.map(s=>s.gallery),tour.gallery.map(s=>s.id));
  const cover=route[0].points.find(p=>p.kind==='image');
  assert.equal(cover.poster,'projects/smarttwin/previews/original-hall.png');
  assert.throws(()=>tour.normalize([{...route[0],points:[{...cover,poster:'https://example.test/file.png'}]}]));
  assert.equal(tour.catalog.length,11);
  for(const entry of tour.catalog){
    const mixed=[...route,{gallery:entry.id,title:entry.title}];
    doc.studio.environments[0].tour360=mixed;
    const saved=validateDocument(doc,x=>x).studio.environments[0].tour360;
    assert.equal(saved[6].gallery,entry.id);
  }
  route[0].title='Cambio';
  route[2].points[0].yaw=11;
  assert.equal(JSON.stringify(museumTour),source);
  const one=tour.galleryRoute(museumTour,'panorama2');
  assert.equal(one.length,1);
  assert(!one[0].points.some(p=>p.kind==='link'));
  for(const bad of [{gallery:'../hall'},{gallery:'panorama2',movie:true},{gallery:'panorama2',asset:'file1'}]){
    doc.studio.environments[0].tour360=[{...bad,title:'Rechazo'}];
    assert.throws(()=>validateDocument(doc,x=>x),/galería/);
  }
});

test('reusing and replacing 360 stops keeps local IDs, cards and pose; deleting cleans only inbound links',()=>{
  const rows=tour.galleryRoute(museumTour);
  const extra=tour.appendCopies(rows,tour.galleryRoute(museumTour));
  const target=rows[extra+1],first=rows[extra];
  assert.equal(extra,6);
  assert.equal(new Set(rows.map(r=>r.id)).size,12);
  assert.equal(first.points[0].to,target.id);
  assert.notEqual(target.id,rows[1].id);
  const original=structuredClone(target);
  tour.replaceSource(target,{asset:'clip',movie:true});
  const {gallery,...meta}=original;
  assert.deepEqual(target,{...meta,asset:'clip',movie:true});
  tour.replaceSource(target,{gallery});
  assert.deepEqual(target,original);
  assert.throws(()=>tour.replaceSource(target,{gallery:'no-such-id'}));
  assert.deepEqual(target,original);
  const views=[{name:'Desde escaneo',stop:target.id},{stop:rows[1].id}];
  tour.remove(rows,extra+1,views);
  assert.deepEqual(views,[{name:'Desde escaneo'},{stop:rows[1].id}]);
  assert(!first.points.some(p=>p.to===target.id));
  assert.equal(rows[0].points[0].to,rows[1].id);
  assert.doesNotThrow(()=>tour.normalize(rows));
  assert.throws(()=>tour.remove(rows,-1));
  assert.throws(()=>tour.appendCopies(rows,Array.from({length:tour.limit},()=>original)));
  assert.equal(rows.length,11);
});

test('legacy implicit panoramas navigate both ways before the first edit',()=>{
  const legacy=[...route,{title:'Galería',asset:'c'}];
  assert.deepEqual(tour.resolve(legacy,0).map(p=>p.target),[1,2]);
  assert.deepEqual(tour.resolve(legacy,2).map(p=>p.target),[0,1]);
  assert(!legacy[0].id);
});

test('portal arrivals use stable stop IDs and never turn filenames into destinations',()=>{
  const legacy=tour.normalize(route);
  const rows=tour.editable(legacy);
  const portal={type:'portal',destination:'project',room:1,stopId:rows[1].id};
  const [saved]=behaviors.normalizeBehaviors([portal]);
  assert.equal(saved.stopId,portal.stopId);
  assert.equal(tour.arrival(legacy,saved.stopId).index,1);
  rows.reverse();
  assert.equal(tour.arrival(rows,saved.stopId).index,0);
  tour.remove(rows,0);
  assert.equal(tour.arrival(rows,saved.stopId),undefined);
  assert.throws(()=>behaviors.normalizeBehaviors([{...portal,stopId:'../private.jpg'}]));
  assert.equal(behaviors.normalizeBehaviors([{...portal,destination:'original'}])[0].stopId,undefined);
  assert(!('stopId' in behaviors.defaultBehavior('portal')));
});
