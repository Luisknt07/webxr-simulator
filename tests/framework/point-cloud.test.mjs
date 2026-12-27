import {createTrack} from '../../packages/render-three/src/SimulationPath.mjs';
import {CloudMotion,NavigationLog,roundCorners,thumb,pointRoute,TravelGesture,slop,stepDistance} from '../../packages/render-three/src/CloudMotion.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import captureSurface from '../../packages/scene-capture/CaptureSurface.cjs';
import {reconstruct,refineColors,edgeHint} from '../../packages/tools/editor/src/ScanMesh.mjs';
import meshEdit from '../../packages/tools/editor/src/ScanMeshControls.cjs';
import geometry from '../../packages/tools/editor/src/CloudSelection.cjs';
import twin from '../../packages/tools/editor/src/TwinPackage.cjs';
import {MotionResolution,developUniforms,syncDevelop} from '../../packages/render-three/src/ScanDevelop.mjs';
import {createHash} from 'node:crypto';
import {archive,dimensions,orientation,packGaussians,depthSorter} from '../../packages/render-three/workers/GaussianReader.mjs';
import {IndoorPlan} from '../../packages/render-three/src/IndoorPlan.mjs';
import {Copc,Las} from 'copc';
import {CloudGroup} from '../../packages/navigation-ui/CloudGroup.js';
import cloud from '../../packages/project-model/shared/point-cloud.cjs';
import {validateDocument} from '../../apps/api/server/validation.js';
import {ply,las,lasHeader,lasSampler,frame} from '../../packages/render-three/workers/PointCloudReader.mjs';

import {CloudContacts,walkBody,flyBody,xrBody,xrFlyBody} from '../../packages/render-three/src/CloudContacts.mjs';
import {Vector3,CatmullRomCurve3} from 'three';
import samples from '../../packages/project-model/shared/tour-samples.cjs';
import panoramas from '../../packages/project-model/shared/panorama-tour.cjs';

const read=data=>async(a,b)=>data.subarray(a,b);
const project=()=>({
  format:'hello-webxr-editor',version:1,rooms:{},
  imports:[{id:'lidar',path:'mapping/flight.copc.laz'},{id:'pic',path:'lobby.jpg'},{id:'out',path:'door.jpeg'}],
  studio:{version:1,environments:[{roomId:'hall',
    pointCloud:{asset:'lidar',up:'z',size:1.4,show:false,clip:[0,0,0,1,1,.75],cuts:[[0,.4,.5,.5,.7,.8]],
      views:[{name:'Vestíbulo',pos:[0,0,.3],target:[0,0,0],stop:'entrance'}]},
    tour360:[{asset:'pic',id:'entrance',title:'Entrada'},{asset:'out',id:'exit',title:'Salida'}]
  }]}
});

test('all three public tours keep independent, editable and resolvable media at every stop',()=>{
  const files=new Set(),images=new Set();
  for(const [index,make] of [cloud.preset,cloud.apartmentTour,cloud.atelierTour].entries()){
    const config=make(),demo=samples.tours[index],p=project();
    assert.equal(config.asset,demo.id);
    assert.equal(config.views.length,[5,6,7][index]);
    p.studio.environments[0].pointCloud=config;
    const saved=()=>validateDocument(p,v=>v).studio.environments[0].pointCloud;
    assert.deepEqual(saved(),config);
    for(const view of config.views){
      const [photo,sphere,video,audio]=view.cards;
      assert.equal(view.cards.length,4);
      for(const card of view.cards)assert(card.pin?.length===3&&card.pin.every(Number.isFinite));
      assert(photo.body&&photo.url.startsWith('https://'));
      assert(!photo.panorama&&sphere.panorama);
      assert.deepEqual([sphere.image,video.video,audio.audio,audio.body],[demo.sphere,demo.video,demo.audio,demo.guide]);
      assert(view.ambience.source);
      images.add(photo.image);
      for(const id of [photo.image,sphere.image,video.video,audio.audio]){
        const entry=samples.media.get(id);
        assert.equal(entry.tour,demo.id);
        assert(samples.files.includes(entry.path));
        files.add(entry.path);
      }
    }
    assert(config.views.some(v=>samples.media.get(v.cards[0].image).path===demo.poster));
    config.views[0].cards[0].body='Recorrido personalizado';
    assert.equal(saved().views[0].cards[0].body,'Recorrido personalizado');
    assert.notEqual(make().views[0].cards[0].body,'Recorrido personalizado');
    config.views[0].cards[1].image=demo.audio;
    assert.throws(saved,/archivo/);
    config.views[0].cards[1]={kind:'info',title:'Sin imagen',panorama:true};
    assert.throws(saved,/panorama/);
  }
  assert.equal(images.size,18);
  assert.equal(files.size,27);
  const hashes=new Set();
  for(const path of files){
    const bytes=fs.readFileSync(path);
    const signature=path.endsWith('.webp')?'WEBP':path.endsWith('.wav')?'WAVE':path.endsWith('.mp4')?'ftyp':null;
    if(signature)assert.equal(bytes.toString('ascii',signature==='ftyp'?4:8,signature==='ftyp'?8:12),signature);
    else assert.equal(bytes.readUInt16BE(0),0xffd8);
    hashes.add(createHash('sha256').update(bytes).digest('hex'));
  }
  assert.equal(hashes.size,files.size);
});

test('the scan edits and 360 bookmarks belong to one level and survive API validation',()=>{
  const input=project(),source=input.studio.environments[0].pointCloud;
  source.url='https://example.com';source.vertices=[1,2,3];
  const result=validateDocument(input,v=>v).studio.environments[0].pointCloud;
  assert.deepEqual(result,cloud.normalize(source));
  assert.equal(result.show,false);
  assert.equal(result.views[0].stop,'entrance');
  assert(!('url' in result || 'vertices' in result));
  result.cuts[0][0]=.1;assert.equal(source.cuts[0][0],0);
  assert.deepEqual(cloud.normalize(cloud.preset()),cloud.preset());
  assert(cloud.budget('auto',true)<cloud.budget('auto',false));
});
test('malformed edits and dangling file or photo references fail before save',()=>{
  const view=project().studio.environments[0].pointCloud.views[0];
  for(const patch of [{asset:'https://example.org'},{asset:'missing'},{asset:'pic'},{size:20},{up:'w'},
    {clip:[0,0,0,1,0,1]},{cuts:[[0,0,0,1,2,1]]},{cuts:Array(9).fill(cloud.full)},
    {views:[{...view,stop:'missing'}]},{views:[{...view,pos:view.target}]},{views:[{...view,pos:[1,1,Infinity]}]},
    {views:Array(49).fill(view)},{show:'yes'},{style:'random'},{detail:'unbounded'}]){
    const input=project();Object.assign(input.studio.environments[0].pointCloud,patch);
    assert.throws(()=>validateDocument(input,v=>v));
  }
});
test('the surface belongs to the selected project and the cloud can still render independently',()=>{
  const input=project(),settings=input.studio.environments[0].pointCloud;
  assert.equal(cloud.normalize(settings).finish,'auto');
  input.imports.push({id:'mesh',path:'models/scan.glb'});
  settings.surface='mesh';
  for(const finish of ['auto','smooth','points']){
    settings.finish=finish;
    assert.deepEqual(validateDocument(input,v=>v).studio.environments[0].pointCloud,cloud.normalize(settings));
  }
  for(const surface of ['https://localhost/a.glb','pic','absent','lidar']){
    settings.surface=surface;
    assert.throws(()=>validateDocument(input,v=>v));
  }
  delete settings.surface;
  settings.finish='unknown';
  assert.throws(()=>cloud.normalize(settings));
});

test('a custom environment uses a project image, rejects missing files and round-trips its lighting',()=>{
  const input=project(),settings=input.studio.environments[0].pointCloud;
  assert.equal(cloud.normalize(settings).background,'off');
  assert.equal(cloud.preset().background,'park');
  Object.assign(settings,{background:'panorama',panorama:'pic',rotation:-130,reflection:.55,exposure:.8});
  const saved=validateDocument(input,v=>v).studio.environments[0].pointCloud;
  assert.deepEqual(saved,cloud.normalize(settings));
  assert.equal(saved.panorama,'pic');
  assert.equal(saved.rotation,-130);
  assert.equal(saved.exposure,.8);
  assert.equal(saved.reflection,.55);
  for(const invalid of [{background:'remote'},{panorama:'https://example.org/'},{panorama:'missing'},
    {panorama:'lidar'},{rotation:181},{exposure:NaN},{exposure:-2.1},{reflection:1.01}]){
    const broken=project();
    Object.assign(broken.studio.environments[0].pointCloud,settings,invalid);
    assert.throws(()=>validateDocument(broken,v=>v));
  }
  assert(!('panorama' in cloud.normalize({...settings,background:'off'})));
});

test('the public fly-in stays outside the building and finishes at the walking pose',()=>{
  const shots=cloud.approach(),views=cloud.preset().views;
  assert.deepEqual(shots[0],views[0]);
  assert.deepEqual(shots.at(-1),views.find(v=>v.walkStart));
  const curve=field=>new CatmullRomCurve3(shots.map(v=>new Vector3().fromArray(v[field])),false,'centripetal');
  const eyes=curve('pos'),targets=curve('target');
  for(let i=0;i<=500;i++){
    const p=eyes.getPoint(i/500);
    assert(p.z>.445&&p.y>-.035);
    assert(p.distanceTo(targets.getPoint(i/500))>.06);
  }
});

test('the sample park and packed terrain stay within the web budget',()=>{
  for(const [path,width,height] of [[cloud.park,4096,2048],[cloud.terrain,1024,2048]]){
    const bytes=fs.readFileSync(new URL('../../'+path,import.meta.url));
    assert.equal(bytes.toString('ascii',8,16),'WEBPVP8 ');
    assert.equal(bytes.readUInt16LE(26)&16383,width);
    assert.equal(bytes.readUInt16LE(28)&16383,height);
    assert(samples.files.includes(path));
    assert(bytes.length<2*1024*1024);
  }
});

test('the facade is a self-contained, compressed mesh with photographic materials',()=>{
  const bytes=fs.readFileSync(new URL('../../'+cloud.sampleSurface,import.meta.url));
  assert.equal(bytes.readUInt32LE(0),0x46546c67);
  assert.equal(bytes.readUInt32LE(4),2);
  assert.equal(bytes.readUInt32LE(8),bytes.length);
  assert(bytes.length<12*1024*1024);
  const end=20+bytes.readUInt32LE(12),doc=JSON.parse(bytes.subarray(20,end));
  assert.equal(bytes.readUInt32LE(end),doc.buffers[0].byteLength);
  assert(doc.images.length&&doc.images.every(i=>!i.uri&&doc.bufferViews[i.bufferView]));
  const parts=doc.meshes[0].primitives;
  assert.equal(doc.materials.filter(m=>m.name?.includes('Vidrio')).length,3);
  assert(parts.some(p=>doc.materials[p.material].name?.includes('Metal')&&p.attributes.NORMAL!=null));
  const draco=doc.bufferViews[parts[0].extensions.KHR_draco_mesh_compression.bufferView];
  assert.equal(bytes.toString('ascii',end+8+draco.byteOffset,end+13+draco.byteOffset),'DRACO');
  let triangles=0;
  const trim=new Set(['Cornisa · grafito','Juntas de sombra','Pliegue de cornisa']);
  for(const p of parts){
    triangles+=doc.accessors[p.indices??p.attributes.POSITION].count/3;
    assert.equal(doc.accessors[p.attributes.TEXCOORD_0].count,doc.accessors[p.attributes.POSITION].count);
    const {name,pbrMetallicRoughness:material}=doc.materials[p.material];
    if(trim.delete(name)){
      const rgba=material.baseColorFactor;
      assert.equal(rgba.length,4);
      assert(rgba.every(v=>Number.isFinite(v)&&v>=0&&v<=1));
      assert.equal(rgba[3],1);
      assert.equal(doc.accessors[p.attributes.NORMAL].count,doc.accessors[p.attributes.POSITION].count);
    }else{
      assert(doc.bufferViews[doc.images[doc.textures[material.baseColorTexture.index].source].bufferView]);
    }
  }
  assert.equal(trim.size,0);
  assert(triangles>200000&&triangles<300000);
});

test('the exterior and interior use full 8K equirectangular images and reciprocal door links',()=>{
  const stops=panoramas.normalize(samples.route());
  const files=new Map(stops.map((s,i)=>[s.asset,samples.photos[i]]));
  panoramas.validateFiles(stops,files);
  assert.equal(stops.length,2);
  for(const [i,stop] of stops.entries()){
    const link=stop.points.find(p=>p.kind==='link'),next=stops[1-i];
    assert.equal(link.to,next.id);
    assert.deepEqual(link.arrival,{yaw:next.heading,pitch:next.tilt});
    const image=fs.readFileSync(new URL('../../'+files.get(stop.asset),import.meta.url));
    assert.equal(image.toString('ascii',8,16),'WEBPVP8 ');
    assert.equal(image.readUInt16LE(26)&16383,8192);
    assert.equal(image.readUInt16LE(28)&16383,4096);
  }
});

const parsePly=(buffer,limit=200)=>ply(read(buffer),buffer,buffer.length,limit,()=>{});
test('3DGS PLY preserves the anisotropic covariance, opacity and stable pose order',async()=>{
  const keys='x y z f_dc_0 f_dc_1 f_dc_2 opacity scale_0 scale_1 scale_2 rot_0 rot_1 rot_2 rot_3'.split(' ');
  const parse=rows=>parsePly(Buffer.from(['ply','format ascii 1.0','element vertex '+rows.length,
    ...keys.map(k=>'property float '+k),'end_header',...rows,''].join('\n')));
  const valid='0 0 -1 0 0 0 0 0 '+Math.log(2)+' 0 1 0 0 0';
  const result=await parse([valid,'NaN 0 0 0 0 0 1 0 0 0 1 0 0 0','0 0 1 0 0 0 -4 0 '+Math.log(2)+' 0 1 0 0 1']);
  assert.equal(result.gaussian.length,16);
  const {atlas,contacts}=packGaussians(result);
  for(const n of [3,8,15]){
    const extra=Array.from({length:3*n},(_,i)=>'f_rest_'+i);
    keys.push(...extra);
    const coeffs=extra.map((_,i)=>i===0?1:i===n?-.5:0).join(' ');
    const shaded=await parse([valid+' '+coeffs,valid.replace('0 0 -1','0 1 0')+' '+coeffs]);
    assert.equal(shaded.palette.terms,n);
    assert.deepEqual(Array.from(shaded.palette.pixels.slice(0,4)),[255,64,128,128]);
    assert.equal(packGaussians(shaded).atlas[23],1);
    keys.splice(-extra.length);
  }
  assert.deepEqual(Array.from(atlas.slice(0,10)),[0,0,-.5,.5,.25,0,0,1,0,.25]);
  assert.equal(atlas[16],1);assert.equal(atlas[19],.25); // 90° Z
  assert.deepEqual(Array.from(contacts),[0,0,-.5]);
  const order=depthSorter(result.position);
  assert.deepEqual(Array.from(order([0,0,1])),[0,1]);
  assert.deepEqual(Array.from(order([0,0,-1])),[1,0]);
  assert.deepEqual(Array.from(order([1,0,0])),[0,1]);
  const visible=depthSorter(result.position,new Float32Array([.01,.01]));
  const first=visible([0,0,1],null,[0,0,0,1,.01]);
  assert.deepEqual(Array.from(first),[0]);
  assert.deepEqual(Array.from(visible([0,0,-1],first.buffer,[0,0,0,1,.01])),[1]);
  await assert.rejects(parse([valid,valid.replace('0 0 -1','1 0 0').replace(/1 0 0 0$/,'NaN 0 0 0')]),/3DGS/);
  assert.throws(()=>packGaussians({...result,gaussian:new Float32Array(16)}),/3DGS/);
});

test('Atelier is local, licensed, revisioned and keeps the SOG maps in one frame',async()=>{
  const config=cloud.atelierTour(),sample=cloud.example(config.asset);
  const doc=project();
  doc.studio.environments[0].pointCloud=config;
  assert.deepEqual(validateDocument(doc,v=>v).studio.environments[0].pointCloud,config);
  assert.equal(config.views.length,7);
  assert.equal(config.up,'y');
  assert.equal(config.views.filter(v=>v.walkStart).length,1);
  assert(samples.files.includes(sample.path)&&!sample.surface);
  assert(cloud.supported('Sala.SOG'));
  assert.doesNotThrow(()=>cloud.validate({pointCloud:{...config,asset:'own'}},new Map([['own','sala.sog']])));
  const bytes=fs.readFileSync(new URL('../../'+sample.path,import.meta.url));
  assert(bytes.length<9*1024*1024);
  const get=archive(bytes),meta=JSON.parse(new TextDecoder().decode(await get('meta.json')));
  assert.equal(meta.count,661466);assert.equal(meta.version,2);
  const notices=fs.readFileSync(new URL('../../modules/turismo/assets/clouds/NOTICE.txt',import.meta.url),'utf8');
  assert(notices.includes('Stephane Agullo')&&notices.includes(createHash('sha256').update(bytes).digest('hex')));
  const shape=dimensions(await get(meta.means.files[0]));
  for(const file of [...meta.means.files,...meta.quats.files,...meta.scales.files,...meta.sh0.files]){
    assert.deepEqual(dimensions(await get(file)),shape);
  }
  assert(shape.width*shape.height>=meta.count);
  assert.throws(()=>archive(bytes.subarray(0,bytes.length-1)));
  assert.throws(()=>dimensions(bytes));
  const image=Uint8Array.from(await get(meta.quats.files[0]));
  image.fill(255,21,25);assert.throws(()=>dimensions(image),/grande/);
  const q=[];
  orientation(3,[128,128,128],0,q);assert.deepEqual(q,[1,0,0,0]);
  for(let axis=0;axis<4;axis++){
    orientation(2,[128,128,128,252+axis],0,q);
    assert(q[axis]>.999&&Math.abs(Math.hypot(...q)-1)<1e-6);
  }
  assert.throws(()=>orientation(2,[0,0,0,0],0,q),/Rotación/);
});

test('ASCII PLY reads only vertices, preserves RGB and samples the whole route',async()=>{
  const header='ply\r\nformat ascii 1.0\r\nelement vertex 5\r\nproperty double x\r\nproperty float y\r\nproperty float z\r\nproperty uchar red\r\nproperty uchar green\r\nproperty uchar blue\r\nelement face 1\r\nproperty list uchar int vertex_indices\r\nend_header\r\n';
  const data=header+Array.from({length:5},(_,i)=>[i,0,1,10*i,128,200].join(' ')).join('\n')+'\n3 0 1 2';
  const out=await parsePly(Buffer.from(data),3);
  assert.equal(out.count,5);assert.equal(out.span,4);
  const withExtremum=Buffer.from(data.replace('1 0 1 10','1 8 1 10'));
  const decimated=await parsePly(withExtremum,3);
  assert.deepEqual(decimated.center,[2,4,1]);
  assert.deepEqual(decimated.extent,(await parsePly(withExtremum)).extent);
  assert.deepEqual([...out.color],[0,128,200,20,128,200,40,128,200]);
  assert.deepEqual([...out.position],[-.5,0,0,0,0,0,.5,0,0]);
  await assert.rejects(parsePly(Buffer.from(header)));
  await assert.rejects(parsePly(Buffer.from(data.replace('property double x','property uint unrelated'))));
});
test('binary PLY obeys endianness and removes the geographic origin before float32 conversion',async()=>{
  for(const little of [true,false]){
    const header=Buffer.from('ply\nformat binary_'+(little?'little':'big')+'_endian 1.0\nelement vertex 2\nproperty double x\nproperty double y\nproperty double z\nend_header\n');
    const buffer=Buffer.alloc(48),d=new DataView(buffer.buffer,buffer.byteOffset);
    for(const i of [0,1])d.setFloat64(i*24,9800000+i*.003,little);
    const out=await parsePly(Buffer.concat([header,buffer]));
    assert(Math.abs(out.span-.003)<1e-6);assert.equal(out.position[3],.5);
    await assert.rejects(parsePly(Buffer.concat([header,buffer.subarray(0,38)])));
  }
});
test('LAS 1.2 format 2 uses scale, offset and 16-bit color and rejects a truncated record',async()=>{
  const b=Buffer.alloc(227+52);b.write('LASF');b[24]=1;b[25]=2;b[104]=2;b.writeUInt32LE(227,96);
  b.writeUInt16LE(26,105);b.writeUInt32LE(2,107);
  for(const i of [0,1,2])b.writeDoubleLE(.001,131+8*i);
  b.writeDoubleLE(9876543,155);b.writeInt32LE(800,253);b.writeUInt16LE(65535,247);
  const h=lasHeader(b);
  const out=await las(read(b),h,b.length,2,()=>{});
  assert(Math.abs(out.center[0]-9876543.4)<1e-7);
  assert.deepEqual([...out.color],[255,0,0,0,0,0]);
  await assert.rejects(las(read(b),h,b.length-1,2,()=>{}));
  assert.throws(()=>lasHeader(Buffer.alloc(375)));
});
test('the attributed drone sample streams a usable root without reading all point blocks',async()=>{
  const path=new URL('../../'+cloud.samplePath,import.meta.url);
  const body=fs.readFileSync(path);
  let bytes=0;
  const get=async(a,b)=>{bytes+=b-a;return body.subarray(a,b);};
  const doc=await Copc.create(get),h=lasHeader(body);
  assert(h.copc&&h.compressed);
  const {nodes}=await Copc.loadHierarchyPage(get,doc.info.rootHierarchyPage);
  const root=nodes['0-0-0-0'];
  const data=await Copc.loadPointDataBuffer(get,doc.header,root);
  const out=lasSampler(h,root.pointCount,100);
  const dv=new DataView(data.buffer,data.byteOffset,data.byteLength);
  for(let i=0;i<out.length;i++)out.point(dv,out.index(i)*h.length);
  const p=out.finish(frame(doc.header.min,doc.header.max));
  assert.equal(p.position.length,300);
  assert(p.color.some(c=>c>0));
  assert(p.position.every(x=>Math.abs(x)<=.501));

  // The lowest COPC level alone must stop an approach to the real entrance.
  const base=frame(doc.header.min,doc.header.max);
  const grid=new CloudContacts(),settings=cloud.preset();
  const all=lasSampler(h,root.pointCount,root.pointCount);
  for(let i=0;i<all.length;i++)all.point(dv,i*h.length);
  grid.configure(base,settings);
  grid.attach('root',all.finish(base).position);
  const entry=settings.views.find(v=>v.walkStart);
  assert(entry);
  for(let x=-8;x<=8;x+=2){
    const pos=new Vector3(x/base.span,entry.pos[1],entry.pos[2]);
    const forward=new Vector3(0,0,-8/base.span);
    assert(grid.slide(pos,forward),'No contact in the 8 m approach at x='+x);
    assert(forward.z<-.1/base.span);
  }
  assert.throws(()=>cloud.normalize({...settings,views:[entry,entry]}));
  assert(Object.keys(nodes).length>10);
  assert.equal(Object.values(nodes).reduce((s,n)=>s+n.pointCount,0),doc.header.pointCount);
  assert(bytes<body.length/3);
  assert(fs.readFileSync(new URL('NOTICE.txt',path),'utf8').includes('Matthew Guertin'));
});

test('a walking capsule slides past walls without tunneling, on both axes and at different metric scales',()=>{
  for(const up of ['y','z'])for(const units of [.001,.01,.3048,1]){
    const s=cloud.normalize({asset:'a',up,units});
    const grid=new CloudContacts(),meta={span:10/units,extent:[1,1,1]};
    grid.configure(meta,s);
    const wall=[];
    for(let i=-45;i<=45;i++)wall.push(0,up==='y'?0:-i/100,up==='y'?i/100:0);
    grid.attach('wall',new Float32Array(wall));
    const eye=new Vector3(-.2,.08,0),fast=new Vector3(.45,0,.11);
    assert(grid.slide(eye,fast));
    assert(fast.x<.18&&fast.x>.15);assert(Math.abs(fast.z-.11)<1e-7);
    for(const body of [walkBody,xrBody])for(const count of [15,30,60,90,120]){
      const p=eye.clone();
      for(let frame=0;frame<count;frame++){
        const step=new Vector3(.45,0,.11).divideScalar(count);
        grid.slide(p,step,body);p.add(step);
      }
      assert(Math.abs(p.z-.11)<1e-7,'A smooth wall must not catch the visitor between samples.');
      assert(Math.abs(-p.x*grid.scale-body.radius)<.002);
    }
    assert(!grid.slide(new Vector3(-.004,.08,0),new Vector3(-.1,0,0)));
    s.cuts=[[.48,0,0,.52,1,1]];grid.configure(meta,s);
    assert(!grid.slide(eye,new Vector3(.45,0,0)));
    s.cuts=[];s.clip=[0,0,0,.48,1,1];grid.configure(meta,s);
    assert(!grid.slide(eye,new Vector3(.45,0,0)));
    s.clip=cloud.full;grid.configure(meta,s);grid.tiles.delete('wall');
    assert(!grid.slide(eye,new Vector3(.45,0,0)));
  }
});
test('ground, ceiling and author-defined barriers work independently of visible point density',()=>{
  const s=cloud.normalize({asset:'a',up:'z'}),meta={span:10,extent:[1,1,1]};
  const grid=new CloudContacts();grid.configure(meta,s);
  grid.attach('floor',new Float32Array([0,0,0,0,0,.32]));
  const eye=new Vector3(0,.2,0);
  for(const sign of [1,-1])assert(grid.slide(eye,new Vector3(0,sign*.25,0)));
  grid.tiles.clear();s.barriers=[[.3,.45,.4,.7,.48,.8]];grid.configure(meta,s);
  assert(grid.slide(eye,new Vector3(0,0,.3)));
  assert(!grid.slide(eye,new Vector3(0,0,-.3)));
  s.collisions=false;grid.configure(meta,s);
  assert(!grid.slide(eye,new Vector3(0,0,.3)));
  const p=project();Object.assign(p.studio.environments[0].pointCloud,{units:.001,barriers:s.barriers,shared:false,immersive:false});
  const round=validateDocument(p,v=>v).studio.environments[0].pointCloud;
  assert.equal(round.units,.001);assert.equal(round.shared,false);assert.equal(round.immersive,false);
  assert.deepEqual(round.barriers,s.barriers);
  for(const invalid of [{units:0},{barriers:[cloud.full.slice(1)]},{barriers:Array(33).fill(cloud.full)},{immersive:1},{shared:'true'},{collisions:null}])
    assert.throws(()=>cloud.normalize({...s,...invalid}));
});

test('a guided inspection synchronizes late arrival, pause and speed without opening media or steering an XR head',()=>{
  let selected=0,opened=0,moved=0;
  const views=[{}, {cards:[{title:'Etiqueta local'}]}];
  const clock={actor:'drone',phase:.2,rate:1.5,playing:true};
  const settings={asset:'scan',shared:true,simulation:{actor:'drone',rate:.5},views};
  const sample={route:'cloud',id:'scan',index:1,card:0,guide:true,pos:[0,0,1],target:[0,0,0],clock};
  const session=panorama=>({id:'shared',hostId:'a',role:'participant',pollMs:100,serverTime:1000,
    participants:[{id:'a',online:true,pose:{panorama,guideAt:800}}]});
  let room=session(sample);
  const sim={track:{duration:10},elapsed:0,config:settings.simulation,refresh(){},unfocus(){}};
  const engine={settings,simulation:sim,contacts:{scale:1},camera:{position:new Vector3()},xr:{},follow(){moved++;}};
  const group=Object.assign(Object.create(CloudGroup.prototype),{
    engine,bar:{},session:()=>({room,user:'b'}),pins:new Map(),action:{setAttribute(){}},count:{},card:{},
    ui:{index:()=>selected,stop(){},select(i,xr){assert(xr);selected=i;},media:{show(i,xr){assert(xr);assert.equal(i,0);opened++;}}},
    marker:()=>({dest:new Vector3(),sprite:{position:new Vector3(),scale:{set(){}}}})
  });
  const tick=()=>group.update(.016);
  tick();assert.equal(sim.elapsed,0);assert(group.card.hidden);
  group.toggle();tick();assert.equal(selected,1);assert.equal(moved,0);
  assert(Math.abs(sim.elapsed-2.375)<.1);assert.equal(sim.guideRate,1.5);assert.equal(sim.config.rate,.5);
  assert.equal(opened,0);assert(!group.card.hidden);group.openCard();assert.equal(opened,1);
  room=session({...sample,card:1,clock:{...clock,phase:.68,playing:false}});
  tick();assert(!sim.playing&&Math.abs(sim.elapsed-6.8)<1e-6);
  assert(group.card.hidden);group.openCard();assert.equal(opened,1);
  engine.xr=null;tick();assert.equal(moved,1);
  group.received-=cloud.guideTimeout;tick();assert(!group.following&&!group.guide);assert.equal(moved,1);
  assert.equal(sim.guideRate,undefined);
  room=session(sample);tick();assert(!group.following);group.toggle();
  room={...room,authorityOnline:false};tick();assert(!group.following);
  room={...session(sample),serverTime:7000};tick();assert(!group.guide);
  room={...session(sample),id:'different',role:'host'};tick();assert(!group.leading&&!group.following);
  assert(!cloud.presence(sample,false).clock);
  assert.throws(()=>cloud.presence({...sample,clock:{...clock,actor:'other'}},true));
  assert.throws(()=>cloud.presence({...sample,clock:{...clock,rate:3}},true));
  assert(Math.abs(cloud.guideTime({...clock,phase:0},10,40,1,9.96)-9.996)<.001);
});

test('a shared cloud validates camera poses, filters captures and does not relay sensor metadata',()=>{
  const config=cloud.preset(),view=config.views[2];
  const raw={...view,route:'cloud',id:config.asset,index:2,guide:true,gps:[1,2],head:[1,2,3]};
  const host=panoramas.presence(raw,true),guest=panoramas.presence(raw,false);
  assert(!guest.guide&&host.guide);
  assert.deepEqual(Object.keys(host).sort(),['guide','id','index','pos','route','target']);
  for(const patch of [{id:'..'},{index:48},{index:-1},{pos:[0,Infinity,0]},{target:[36,0,0]},{target:view.pos}])
    assert.throws(()=>panoramas.presence({...raw,...patch},true));
  const row=(id,panorama)=>({id,displayName:id,online:true,pose:{panorama}});
  const room={hostId:'a',participants:[row('a',host),row('b',host),row('self',guest),row('other',{...host,id:'scan2'}),
    row('bad',{...host,index:9}),row('bad2',{...host,target:null}),{...row('gone',host),online:false}]};
  assert.deepEqual(cloud.group(room,config,'self').map(p=>[p.name,p.guide]),[['a',true],['b',false]]);
  room.authorityOnline=false;
  assert(!cloud.group(room,config,'self').some(p=>p.guide));
  assert.deepEqual(cloud.group(room,{...config,shared:false},'self'),[]);
});

test('indoor eye height, pace and source floor persist independently of the outdoor visit',()=>{
  const doc=project(),s=cloud.apartmentTour();
  s.indoor={floor:-.32,eye:1.45,speed:.9};
  doc.studio.environments[0].pointCloud=s;
  assert.deepEqual(validateDocument(doc,v=>v).studio.environments[0].pointCloud,s);
  assert(!cloud.preset().indoor);
  assert.equal(s.background,'off');
  assert.deepEqual(cloud.indoorSettings({}),{eye:1.6,speed:1.2});
  for(const indoor of [null,true,[],{eye:2.2},{floor:NaN},{speed:0},{speed:'1'}]){
    assert.throws(()=>cloud.normalize({...s,indoor}));
  }
});

test('indoor routing keeps floor support and wall clearance across all sample budgets',async()=>{
  const s=cloud.apartmentTour(),example=cloud.example(s.asset);
  const bytes=fs.readFileSync(new URL('../../'+example.path,import.meta.url));
  const h=lasHeader(bytes);
  assert(h.compressed&&!h.copc&&h.count===780000);
  const raw=await Las.PointData.decompressFile(bytes);
  const buffer=new DataView(raw.buffer,raw.byteOffset,raw.byteLength);
  for(const limit of [800000,520000,280000,140000]){
    const sampler=lasSampler(h,h.count,limit);
    for(let i=0;i<sampler.length;i++)sampler.point(buffer,sampler.index(i)*h.length);
    const meta=sampler.finish(h.origin);
    assert(Math.abs(meta.span-26.682)<1e-6);
    const contacts=new CloudContacts();contacts.configure(meta,s);contacts.attach('file',meta.position);
    const plan=new IndoorPlan(meta,contacts,s);
    const loop=createTrack(s,plan.scale,plan);
    assert(Math.abs(loop.length-4.482)<.01);
    let previous=loop.sample(0).p.divideScalar(plan.scale);
    for(let t=0;t<loop.duration;t+=.02){
      const {p,yaw,speed}=loop.sample(t);
      assert(Number.isFinite(yaw)&&speed>=0&&speed<=.361);
      p.divideScalar(plan.scale);
      assert(plan.clear(previous,p),'Robot blocked at '+t+' s, budget '+limit);
      previous=p;
    }
    assert(plan.clear(previous,loop.sample(0).p.divideScalar(plan.scale)));
    let total=0,samples=0;
    const places=s.views.map(({pos})=>plan.snap(pos[0],pos[2],0));
    assert(places.every(Boolean));
    assert(!plan.clear(places[0],places.at(-1)));
    assert(!plan.clear(places[0],places.at(-1),true));
    if(limit===280000){
      // A visible patch beside a dining chair, tapped on a 390 × 844 screen.
      const floor=plan.snap(.278648,-.046181,0);
      assert(plan.clear(places[0],floor,true));
      assert(!plan.clear(places[0],floor));
      const detour=plan.route(places[0],floor);
      assert(detour.points.length>2&&Math.abs(detour.length-2.895)<.01);
    }
    for(let i=1;i<places.length;i++){
      const route=plan.route(places[i-1],places[i]);
      assert(route);total+=route.length;
      const curve=roundCorners(route,plan);
      for(let j=1;j<curve.points.length;j++)assert(plan.clear(curve.points[j-1],curve.points[j]));
      for(let j=1;j<route.points.length;j++){
        const start=route.points[j-1],end=route.points[j];
        assert(plan.clear(start,end));
        const steps=Math.ceil((route.times[j]-route.times[j-1])/.02);
        const p=new Vector3(),prev=new Vector3().copy(start);
        for(let k=0;k<=steps;k++){
          p.copy(start).lerp(end,k/steps);
          assert.equal(plan.grid[plan.index(p.x,p.z)],1);
          assert(!contacts.blocks(prev,p.x,p.y,p.z));
          prev.copy(p);
          assert(Math.abs(p.y*meta.span+meta.center[2]-1.6)<.00001);
          samples++;
        }
      }
    }
    assert(total>26.7&&total<27.2&&samples>1350);
    assert(plan.route(places.at(-1),places[0]));
    const stock=plan.grid.slice(),covered=grid=>grid.filter(v=>v===1).length;
    plan.setClearance(walkBody.radius);
    assert(covered(plan.grid)>covered(stock)*1.1);
    for(const stop of places)assert(plan.snap(stop.x,stop.z,0));
    const start=new Vector3().copy(places[0]);
    const spot=pointRoute(start,new Vector3(.96,-.63,-.27).normalize(),contacts,plan,false,walkBody,4,s.indoor.eye);
    assert(spot?.length>=.12&&spot.length<=4);
    for(let j=1;j<spot.points.length;j++)assert(plan.clear(spot.points[j-1],spot.points[j]));
    plan.setClearance(.26);
    assert.deepEqual(plan.grid,stock);
  }
});

test('indoor contact slides along furniture, preserves a doorway and stops at a closed diagonal',()=>{
  const plan=Object.assign(Object.create(IndoorPlan.prototype),{
    x0:0,z0:0,width:12,height:12,cell:.1,scale:1,eye:1.6,grid:new Uint8Array(144).fill(1)
  });
  // Wall at 50 cm, with a doorway at 70–90 cm. The floor mask is
  // independent of the render mesh, frame rate and control sensitivity.
  for(let row=0;row<12;row++)if(row!==7&&row!==8)plan.grid[row*12+5]=2;
  for(const frames of [1,15,30,60,120]){
    const start=new Vector3(.23,plan.eye,.15);
    for(let i=0;i<frames;i++){
      const d=new Vector3(.62,0,.48).divideScalar(frames);
      plan.slide(start,d);start.add(d);
    }
    assert(start.x<.5&&start.x>.499);
    assert(Math.abs(start.z-.63)<1e-6);
    const through=new Vector3(.9,0,0);
    assert(!plan.slide(new Vector3(.11,plan.eye,.8),through));
    assert(Math.abs(through.x-.9)<1e-6);
  }
  plan.grid[5*12+4]=2;plan.grid[5*12+5]=1;
  const corner=new Vector3(.45,plan.eye,.45),d=new Vector3(.2,0,.2);
  assert(!plan.clear(corner,corner.clone().add(d)));
  assert(plan.slide(corner,d));assert(d.x<.05&&d.z<.05);
});

test('walking does not jump gaps, cross a glass barrier or acquire vertical speed',()=>{
  for(const up of ['y','z'])for(const units of [.001,.01,.3048,1]){
    const s=cloud.normalize({asset:'flat',units,up,indoor:{eye:1.3}});
    const meta={span:6/units,extent:[1,1,1],center:[10,10,10]};
    const points=[];
    for(let i=-49;i<50;i++)for(let j=-49;j<50;j++){
      if(Math.abs(i)>=6)points.push(i/100,up==='y'?-.2:j/100,up==='z'?-.2:j/100);
    }
    const contacts=new CloudContacts();contacts.configure(meta,s);
    contacts.attach('rooms',Float32Array.from(points));
    const plan=new IndoorPlan(meta,contacts,s);
    const a=plan.snap(-.3,0),b=plan.snap(.3,0);
    assert(a&&b&&Math.abs(a.y-(-.2+1.3/6))<1e-5);
    assert(!plan.route(a,b));
    const delta=new Vector3(.62,1,.12);
    assert(plan.slide(a,delta));assert.equal(delta.y,0);assert(delta.x<.25&&delta.z>.1);
    s.barriers=[[.24,0,0,.26,1,1]];
    contacts.configure(meta,s);
    const next=new IndoorPlan(meta,contacts,s);
    assert(!next.route(a,next.snap(-.16,.1)));
    assert.equal(next.snap(-.25,0,.05),undefined);
  }
});

test('photographic finish and anchored orientation survive project validation without changing originals',()=>{
  const doc=project(),s=cloud.preset(),v=s.views[0];
  doc.studio.environments[0].pointCloud=s;
  s.grade=cloud.grade({near:.4,saturation:.13,shadows:-.16,highlights:.3});
  s.exposure=.7;s.enhance=false;
  assert.throws(()=>cloud.normalize({...s,enhance:'false'}));
  v.photo=cloud.anchor('pic',[43,-24,9]);
  const saved=()=>validateDocument(doc,v=>v).studio.environments[0].pointCloud;
  assert.deepEqual(saved(),s);
  const {right,up}=v.photo,r=new Vector3(...right),u=new Vector3(...up);
  assert(Math.abs(r.dot(u))<1e-10&&Math.abs(u.length()-1)<1e-10);
  const unit=developUniforms();syncDevelop(unit,s,20);
  assert(unit.graded.value&&Math.abs(unit.nearFade.value-.02)<1e-7);
  syncDevelop(unit,s,20,true);
  assert.equal(unit.graded.value,false);assert.equal(unit.nearFade.value,0);
  for(const g of [{saturation:4},{temperature:3,contrast:NaN},{near:-1},{warmth:'1'},null])
    assert.throws(()=>cloud.normalize({...s,grade:g}));
  for(const a of [[0,92,1],[NaN,0,0],[0,1],[0,0,89,0]])assert.throws(()=>cloud.anchor('pic',a));
  v.photo.asset='absent';assert.throws(saved,/fotografía/);
  for(const make of [cloud.preset,cloud.apartmentTour,cloud.atelierTour]){
    const stop=make().views.find(v=>v.photo);
    assert.equal(stop.photo.asset,stop.cards[1].image);
    const facing=new Vector3(...stop.target).sub(new Vector3(...stop.pos));facing.y=0;
    const dir=new Vector3(...stop.photo.up).cross(new Vector3(...stop.photo.right));
    assert(facing.normalize().dot(dir)>.999999);
  }
});

test('a moving Gaussian field adapts to sustained load, never to one spike or a stationary sort',()=>{
  const governor=new MotionResolution();
  let t=1;
  const step=(dt,budget=16.7)=>governor.sample(t+=dt,true,true,budget);
  step(16);step(90);for(let i=0;i<5;i++)assert.equal(step(16),1);
  for(let i=0;i<2;i++)assert.equal(step(21),1);
  assert.equal(step(21),.6875);
  for(let i=0;i<12;i++)assert.equal(step(12.5),.6875);
  assert.equal(governor.sample(t+=12,true,false,16.7),1);
  for(let i=0;i<30;i++)assert.equal(step(25,33.3),1);
  for(let i=0;i<20;i++)step(60,33.3);
  assert.equal(governor.scale,.625);
  assert.equal(governor.sample(t+=250,false,true,33.3),1);
});

test('motion resolution only reduces after sustained work and restores the still image',()=>{
  const governor=new MotionResolution();
  let at=1;
  for(let i=0;i<12;i++)assert.equal(governor.sample(at+=45,true,true),1);
  for(let i=0;i<100;i++)governor.sample(at+=34,true,true);
  assert.equal(governor.scale,.625);
  assert.equal(governor.sample(at+=260,false,true),1);
  for(let i=0;i<60;i++)governor.sample(at+=16,true,true);
  assert.equal(governor.scale,1);
  for(let i=0;i<100;i++)assert.equal(governor.sample(at+=80,true,false),1);
});

test('portable twin keeps exactly the used files once and remaps every resource and route',async()=>{
  const p=project(),env=p.studio.environments[0],v=env.pointCloud.views[0];
  v.photo=cloud.anchor('pic',[12,1,0]);
  v.cards=[{kind:'image',image:'pic',title:'Entrada'},{kind:'audio',title:'Guía',audio:'track'}];
  v.ambience={source:'file',asset:'track'};
  env.pointCloud.grade={contrast:.3};
  env.tour360[1].points=[{kind:'link',to:'entrance',yaw:0,pitch:1}];
  env.tour360[0].cover='hero';
  const imports=[...p.imports,{id:'hero',path:'hero.webp'},{id:'track',path:'guide.mp3'},{id:'other',path:'secret.jpg'}];
  const library={imports,getURL:e=>'data:application/octet-stream,'+e.id};
  const file=await twin.pack(env.pointCloud,env.tour360,library);
  const pkg=await twin.open(file);
  assert.equal(pkg.files.length,5);
  assert(!pkg.files.some(f=>f.name==='secret.jpg'));
  const entries=await Promise.all(pkg.files.map(async f=>({id:'new-'+await f.text(),path:f.name})));
  const {pointCloud:scan,tour360}=pkg.restore(entries);
  assert.equal(scan.asset,'new-lidar');assert.equal(scan.grade.contrast,.3);
  assert.equal(scan.views[0].photo.asset,'new-pic');
  assert.equal(scan.views[0].cards[1].audio,'new-track');
  assert.equal(scan.views[0].ambience.asset,'new-track');
  assert.equal(tour360[0].cover,'new-hero');
  assert.equal(tour360[1].asset,'new-out');assert.equal(tour360[1].points[0].to,'entrance');
  assert.equal(v.cards[0].image,'pic');
  for(const bad of [file.slice(0,-1),new Blob([file,'x']),new Blob(['STWIN01\n',new Uint8Array(36)])])
    await assert.rejects(twin.open(bad));
  const item=await twin.open(await twin.pack(cloud.atelierTour(),[],{imports:[]}));
  assert.equal(item.files.length,0);
  assert.deepEqual(item.restore([]).pointCloud,cloud.atelierTour());
});

test('light route computes links in the camera frame and reuses shared media',()=>{
  const scan=cloud.apartmentTour(),ids=scan.views.map((_,i)=>'sphere'+i);
  const media=new Map([...samples.media.keys()].map(key=>[key,'copy-'+key]));
  const rows=twin.lightTour(scan,ids,media);
  assert.equal(rows.length,6);
  assert.deepEqual(rows[1].points.filter(p=>p.kind==='link').map(p=>p.to),['twin-3','twin-1']);
  assert(rows[0].points.find(p=>p.kind==='audio').audio.startsWith('copy-tour-'));
  assert(!rows[0].points.some(p=>p.panorama));
  assert(rows[0].ambience.source);
  assert.deepEqual(rows.at(-1).points.filter(p=>p.kind==='link').map(p=>p.to),['twin-5']);
  const point=(x,z,dx,dz)=>({name:'Vista',target:[x+dx,1,z+dz],pos:[x,1,z]});
  const way=twin.lightTour({views:[point(0,0,1,0),point(1,0,1,0),point(1,1,-1,0)]},ids.slice(0,3));
  assert.equal(way[0].points[0].yaw,0);
  assert.equal(way[1].points[0].yaw,90);
});

test('walk, coast, look, wheel and radial stick are stable across display rates',()=>{
  function sample(hz){
    const d=new CloudMotion(),s=new Vector3();
    d.look(88,-23,390,844,true);d.scroll(-100,0);
    let yaw=0,wheel=0;
    for(let i=0;i<hz;i++){
      s.add(d.step(new Vector3(0,0,-1),1/hz));
      yaw+=d.take('yaw',1/hz);wheel+=d.take('wheel',1/hz);
      if(!i)assert(d.velocity.length()>0&&d.velocity.length()<.4);
    }
    const walked=-s.z;
    for(let i=0;i<2*hz;i++)s.add(d.step(new Vector3(),1/hz));
    assert(!d.moving&&-s.z-walked<.063);
    assert(Math.abs(yaw+88*1.65/390)<1e-6&&Math.abs(wheel-1)<.0001);
    d.reset();assert(!d.active);
    return walked;
  }
  for(const hz of [30,60,90,120])assert(Math.abs(sample(hz)-.90000453999)<1e-8);
  const instant=new CloudMotion(true);
  assert.equal(instant.step(new Vector3(0,0,-1),.02).z,-.02);
  assert.equal(instant.step(new Vector3(),.02).length(),0);
  assert.deepEqual(thumb(.05,.05),{x:0,y:0});
  const p=thumb(1,1);
  assert(Math.abs(Math.hypot(p.x,p.y)-1)<1e-8&&p.x===p.y);
  const d=new CloudMotion();d.scroll(1500,1);assert.equal(d.wheel,-2);
  d.scroll(1500,1);assert.equal(d.wheel,-3);d.step(new Vector3(0,1,0),.05,true);
  d.reset();assert.equal(d.active,false);
});

test('interior corners curve only in open space, never through a blocked diagonal',()=>{
  const route={points:[new Vector3(0,1,0),new Vector3(1,1,0),new Vector3(1,1,1)],length:2};
  const curved=roundCorners(route,{scale:1,clear:()=>true});
  assert(curved.points.length>3&&curved.length<2);
  assert.deepEqual(curved.points[0],route.points[0]);
  assert.deepEqual(curved.points.at(-1),route.points.at(-1));
  const hard=roundCorners(route,{scale:1,clear:(a,b)=>a.x===b.x||a.z===b.z});
  assert.deepEqual(hard.points,route.points);
});

test('3D exhibit pins survive validation, portable projects and the light route camera frame',async()=>{
  const p=project(),scan=cloud.apartmentTour(),v=scan.views[0];
  p.studio.environments[0].pointCloud=scan;
  const saved=()=>validateDocument(p,v=>v).studio.environments[0].pointCloud;
  for(const pin of [null,{},[1,2],[1,1,'1'],[0,NaN,0],[Infinity,0,0],[0,0,-17]]){
    v.cards[0].pin=pin;
    assert.throws(saved);
  }
  const pin=[v.pos[0]+.1,v.pos[1]+.1,v.pos[2]];
  v.cards[0].pin=pin;
  const value=saved();
  assert.deepEqual(value.views[0].cards[0].pin,pin);
  assert.notEqual(value.views[0].cards[0].pin,pin);
  const pack=await twin.open(await twin.pack(value,[],{imports:[]}));
  assert.deepEqual(pack.restore([]).pointCloud.views[0].cards[0].pin,pin);
  const points=twin.lightTour(value,value.views.map((_,i)=>'img-'+i))[0].points;
  const image=points.find(p=>p.kind==='image');
  assert(Math.abs(image.yaw-(90-cloud.heading(v)))<.001);
  assert(Math.abs(image.pitch-45)<.001);
  assert(!Object.hasOwn(image,'pin'));
});

test('animated tours are optional, bounded and portable without scripts or geometry',async()=>{
  const scan=cloud.atelierTour();
  assert.equal(scan.simulation.actor,'butterflies');
  const legacy={...scan};delete legacy.simulation;
  assert(!('simulation' in cloud.normalize(legacy)));
  const a=[0,0,1],b=[0,.1,1];
  for(const bad of [null,[],{actor:['drone']},{actor:'constructor'},{actor:'custom.js'},{actor:'robot',path:[a,b]},
    ...[{rate:2.1},{rate:0},{play:1},{path:[a]},{path:[a,[NaN,0,1]]},{path:[a,b,a]},
      {path:Array.from({length:18},(_,i)=>i%2?a:b)}].map(x=>({actor:'drone',...x}))]){
    assert.throws(()=>cloud.normalize({...scan,simulation:bad}));
  }
  const simulation={actor:'drone',path:[a,b],rate:.5,play:false};
  const pack=await twin.open(await twin.pack({...scan,simulation},[],{imports:[]}));
  const saved=pack.restore([]).pointCloud.simulation;
  assert.deepEqual(saved,simulation);
  const track=createTrack({simulation:saved},20);
  assert.equal(track.length,4);
  assert(track.sample(0).p.distanceTo(new Vector3(0,0,20))<1e-8);
  assert(track.sample(track.duration/2).p.distanceTo(new Vector3(0,2,20))<1e-8);
  assert.throws(()=>createTrack(cloud.apartmentTour(),20),/planta/);
});
test('flight follows a closed, metre-scaled trajectory with repeatable poses',()=>{
  for(const scan of [cloud.preset(),cloud.atelierTour()]){
    for(const path of [scan.simulation.path,[]]){
      const leg=createTrack({...scan,simulation:{...scan.simulation,path}},51);
      assert(leg.duration>=4&&leg.length>0);
      assert(leg.trace[0].distanceTo(leg.trace.at(-1))<1e-7);
      for(let i=0;i<200;i++){
        const time=leg.duration*i/200;
        const {p,yaw,speed,acceleration}=leg.sample(time);
        assert(Number.isFinite(yaw+speed+acceleration.length()));
        assert(p.distanceTo(leg.sample(time+leg.duration).p)<1e-7);
      }
    }
  }
});

test('inspection beams return the nearest resident sample in metres across axes, cuts and gaps',()=>{
  const origin=new Vector3(),dir=new Vector3(0,0,-1);
  for(const up of ['y','z']){
    const settings={...cloud.preset(),up,units:2};
    const grid=new CloudContacts(),meta={span:5,extent:[1,1,1]};
    grid.configure(meta,settings);
    const at=(x,y,z)=>up==='z'?[x,-z,y]:[x,y,z];
    grid.attach('far',new Float32Array(at(0,0,-.40)));
    grid.attach('near',new Float32Array([...at(.009,0,-.2),...at(.02,0,-.1),...at(0,0,.1)]));
    assert(Math.abs(grid.firstEcho(origin,dir)-2)<1e-5);
    assert.equal(grid.firstEcho(origin,new Vector3(0,-1,0)),null);
    settings.cuts=[up==='z'?[0,.68,0,1,.72,1]:[0,0,.28,1,1,.32]];
    grid.configure(meta,settings);
    assert(Math.abs(grid.firstEcho(origin,dir)-4)<1e-5);
    grid.tiles.delete('far');
    assert.equal(grid.firstEcho(origin,dir),null);
    settings.cuts=[];grid.configure(meta,settings);
    grid.attach('diagonal',new Float32Array(at(-.2,.2,-.2)));
    assert(Math.abs(grid.firstEcho(origin,new Vector3(-1,1,-1).normalize())-Math.sqrt(12))<1e-5);
  }
});

test('opt-in navigation timing separates headset and screen and excludes pauses',()=>{
  const log=new NavigationLog();
  for(let n=0;n<=20;n++)log.sample(n*16,'Pantalla');
  log.sample(480,'Pantalla');log.blocked();log.pause();
  log.sample(9080,'Pantalla');log.sample(9100,'Pantalla');
  log.sample(18000,'WebXR');log.sample(18012,'WebXR');
  assert.deepEqual(log.report(),[
    {mode:'Pantalla',intervals:22,elapsedMs:500,medianMs:16,p95Ms:20,maxMs:160,over100Ms:1,blocked:1,
      budgetMs:16.7,overBudget:2,hz:null,estimatedMissed:null,samples:24,stereo:0,breaks:{interrupciones:1},renders:{}},
    {mode:'WebXR',intervals:1,elapsedMs:12,medianMs:12,p95Ms:12,maxMs:12,over100Ms:0,blocked:0,
      budgetMs:null,overBudget:null,hz:null,estimatedMissed:null,samples:2,stereo:0,breaks:{},renders:{}}
  ]);
});

test('navigation budgets split refresh changes, ignore repeated tracking loss and keep aggregate network timing',()=>{
  const log=new NavigationLog(true);
  log.sample(0,'Pantalla');log.rendered('foto');log.poll(50,75);
  log.sample(33.31,'Pantalla');log.rendered('malla');log.poll(30,65);
  log.sample(80,'WebXR',90,2);log.sample(113.33,'WebXR',90,2);
  log.pause('seguimiento');log.pause('seguimiento');
  log.sample(4500,'WebXR',90,2);log.sample(4511.1,'WebXR',90,2);
  log.sample(5512,'WebXR',72,2);
  const [mobile,fast,other]=log.report();
  assert.equal(mobile.budgetMs,33.3);assert.equal(mobile.overBudget,1);
  assert.deepEqual(mobile.renders,{foto:1,malla:1});
  assert.deepEqual(mobile.network,{polls:2,totalMs:80,maxMs:50,guideSamples:2,maxGuideAgeMs:75});
  assert.equal(fast.stereo,4);assert.equal(fast.estimatedMissed,2);
  assert.equal(fast.p95Ms,33.3);assert.equal(fast.overBudget,1);
  assert.deepEqual(fast.breaks,{seguimiento:1});assert.equal(other.hz,72);
  assert.equal(other.p95Ms,null);assert.equal(other.intervals,0);
});

test('tap pairs ignore jitter, drags, long presses, a second finger and input changes',()=>{
  const g=new TravelGesture();
  const press=(time,type='mouse',x=0,id=1)=>({timeStamp:time,pointerType:type,clientX:x,clientY:0,isPrimary:true,pointerId:id,button:0});
  function tap(time,type,x,duration=40){
    g.down(press(time,type,x));return g.up(press(time+duration,type,x));
  }
  assert.equal(tap(10,'mouse',1),1);
  assert.equal(tap(112,'mouse',4),2);
  assert.equal(tap(236,'touch',1),1);
  assert.equal(tap(513,'touch',22),2);
  assert.equal(tap(650,'touch',1),1);
  assert.equal(tap(700,'mouse',1),1);
  assert.equal(tap(750,'mouse',14),1);
  assert.equal(tap(1201,'mouse',14),1);
  g.down(press(1300));g.move(press(1315,'mouse',15));
  assert.equal(g.up(press(1360)),0);
  assert.equal(tap(1400,'mouse',0,435),0);
  g.down(press(1900,'touch'));g.down({...press(1910,'touch',18,2),isPrimary:false});
  assert.equal(g.up(press(1930,'touch')),0);
  g.down(press(1950,'mouse'));assert.equal(g.up(press(1990,'mouse',3)),1);
  g.reset();assert.equal(tap(2020,'mouse',0),1);
  g.down(press(2060));g.move({...press(2070),getCoalescedEvents:()=>[press(2065,'mouse',10)]});
  assert.equal(g.up(press(2090)),0);
  assert.equal(tap(2120,'mouse',0),1);
  g.down(press(2170));assert.equal(g.up(press(2190,'mouse',0,3)),0);
  assert.equal(slop('mouse'),4);assert.equal(slop('touch'),9);
});
test('a transfer targets the floor on foot, follows the ray in flight and never jumps across an authored barrier',()=>{
  const meta={span:20,extent:[1,1,1]},c=new CloudContacts();
  const settings=cloud.normalize({asset:'room',up:'y'});
  const p=new Vector3(0,.08,0),down=new Vector3(0,-1,-1).normalize(),forward=new Vector3(0,0,-1);
  c.configure(meta,settings);
  const route=(ray,flight,limit=4)=>pointRoute(p,ray,c,null,flight,flight?flyBody:walkBody,limit,1.6);
  assert(Math.abs(route(down,false).length-1.6)<1e-6);
  assert.equal(route(down,false).points.at(-1).y,p.y);
  assert(route(down,true).points.at(-1).y<p.y);
  assert.equal(route(forward,false,2).length,2);
  settings.barriers=[[.4,.4,.399,.6,.6,.4]];
  c.configure(meta,settings);
  for(const flying of [false,true]){
    const stop=route(forward,flying,8);
    const free=c.reach(p,new Vector3(0,0,-.4),flying?flyBody:walkBody)*8;
    assert(free>1.6&&free<=1.84);
    assert(stop.length>1.2&&stop.length<=free+1e-9);
    assert.equal(stop.points.at(-1).z,-stop.length/20);
  }
  assert.equal(stepDistance(0),0);assert.equal(stepDistance(1),1);
  assert(stepDistance(.01)<.001&&stepDistance(.99)>.999);
  for(let i=0;i<100;i++)assert(stepDistance(i/100)<stepDistance((i+1)/100));
});

test('turning away keeps local COPC contacts after removing visual tiles, within a separate cap',()=>{
  const c=new CloudContacts(),s=cloud.normalize({asset:'room',up:'y'});
  c.configure({span:20,extent:[1,1,1]},s);
  const p=new Vector3(-.05,.08,0);
  const wall=new Float32Array([0,.06,0]);
  c.attach('far',new Float32Array([.40,.06,0]));
  c.attach('mid',new Float32Array([.06,.06,0]));
  c.attach('wall',wall);
  c.attach('visible',new Float32Array([.44,.06,0]));
  for(const key of ['far','mid','wall'])c.detach(key);
  assert(c.prune(p,1));
  assert.deepEqual([...c.tiles.keys()],['wall','visible']);
  assert.equal(c.tiles.get('wall').points,wall);
  assert(c.slide(p,new Vector3(.1,0,0),walkBody));
  assert(!c.prune(p));
  c.attach('wall',wall);
  assert(!c.prune(new Vector3(.3,0,0)));
  c.detach('wall');
  assert(c.prune(new Vector3(.3,0,0)));
  assert(!c.tiles.has('wall'));
});

test('a flying camera clears furniture while a walking body still stops and slides along it',()=>{
  const c=new CloudContacts(),s=cloud.normalize({asset:'desk',up:'y'});
  c.configure({span:10,extent:[1,1,1]},s);
  const table=[];
  for(let i=-8;i<9;i++)table.push(0,.08,i/100);
  c.attach('desk',new Float32Array(table));
  const eye=new Vector3(-.20,.16,0);
  const delta=new Vector3(.45,0,0);
  assert(c.slide(eye,delta,walkBody));assert(delta.x<.19&&delta.x>.16);
  const across=new Vector3(.45,0,0);
  assert(!c.slide(eye,across,flyBody));assert(Math.abs(across.x-.45)<1e-7);
  for(const body of [walkBody,xrBody])for(const frames of [1,15,30,90,120]){
    const p=eye.clone();
    for(let i=0;i<frames;i++){
      const d=across.clone().divideScalar(frames);
      c.slide(p,d,body);p.add(d);
    }
    const clearance=-p.x*c.scale;
    assert(clearance>=body.radius-1e-7&&clearance<=body.radius+.002);
  }
  assert(c.slide(eye,across.clone(),xrBody));
  assert(!c.slide(eye,across.clone(),xrFlyBody));
  eye.y=.09;
  assert(c.slide(eye,across.clone(),xrFlyBody));
  assert(c.slide(eye,across,flyBody));assert(across.x<.20);
});

test('geometry samples include hidden resident tiles, preserve RGB and stay bounded across flat axes',()=>{
  const tile=(positions,color)=>({mesh:{visible:false,geometry:{attributes:{
    position:{array:Float32Array.from(positions),count:positions.length/3},tint:{array:Uint8Array.from(color)}
  }}}});
  const source={tiles:new Map([[1,tile([-.5,-.25,0,0,0,0],[1,2,3,4,5,6])],[2,{}],[3,tile([.5,.25,0],[7,8,9])]]),
    meta:{extent:[1,.5,0],span:8}};
  const sample=geometry.sample(source,2);
  assert.deepEqual([...sample.xyz],[0,0,.5,1,1,.5]);
  assert.deepEqual([...sample.rgb],[1,2,3,7,8,9]);
  source.tiles.clear();assert.throws(()=>geometry.sample(source),/carguen/);
  assert.equal(sample.count,2);
});

test('orthographic drags preserve the perpendicular limits in Y-up and Z-up captures',()=>{
  const initial=[.05,.1,.15,.9,.85,.8],a=[.2,.3,.4],b=[.6,.7,.75];
  for(const up of ['y','z'])for(const view of ['top','front','side','orbit']){
    const frame=geometry.projection(view,up,[1,.137,.91]);
    const next=frame.rect(initial,frame.project(b),frame.project(a));
    const axes={top:[0,up==='y'?2:1],front:[0,up==='y'?1:2],side:up==='y'?[2,1]:[1,2],orbit:[]};
    assert.deepEqual(frame.axes,axes[view]);
    for(let i=0;i<6;i++){
      const target=frame.axes.includes(i%3)?[...a,...b][i]:initial[i];
      assert(Math.abs(next[i]-target)<1e-9);
    }
    assert.deepEqual(frame.rect(initial,[0,0],[0,0]),initial);
    assert.deepEqual(frame.rect(initial,[0,0],[frame.width,10]),initial);
    assert.deepEqual(frame.rect(cloud.full,[-99,-99],[4000,4000]),cloud.full);
  }
});

test('geometry edits are reversible, retain a crop across hides and barriers, and save through the API and .stwin',async()=>{
  const p=project(),env=p.studio.environments[0];
  const data=cloud.normalize({...env.pointCloud,clip:cloud.full,cuts:[]});
  const points={count:4,xyz:[0,0,0,.25,.4,.5,.65,.4,.5,.85,1,1]};
  const edit=geometry.history(data,points),clip=[.2,0,0,.9,1,1],zone=[.6,.3,0,.7,.5,1];
  assert.equal(edit.change('clip',cloud.full),false);assert(!edit.back);
  assert.equal(edit.coverage.remaining,4);
  edit.change('clip',clip);edit.change('hide',zone);
  assert.equal(edit.coverage.remaining,2);
  assert.throws(()=>edit.change('hide',zone),/oculta/);
  assert.throws(()=>edit.change('hide',clip),/vacía/);
  assert.throws(()=>edit.change('clip',zone),/vacía/);
  assert.throws(()=>edit.change('hide',[.05,0,0,.1,1,1]),/visibles/);
  edit.change('barrier',zone);assert.throws(()=>edit.change('barrier',zone),/existe/);
  assert.deepEqual(edit.current.clip,clip);assert.deepEqual(edit.current.cuts,[zone]);
  assert.deepEqual(data.clip,cloud.full);assert.equal(data.cuts.length+data.barriers.length,0);
  edit.change('restore',0);assert.equal(edit.coverage.remaining,3);
  edit.step(-1);assert.equal(edit.coverage.remaining,2);
  edit.step(1);assert.equal(edit.coverage.remaining,3);edit.step(-1);
  edit.change('remove',0);assert.equal(edit.forward,false);
  edit.step(-1);assert.deepEqual(edit.current.barriers,[zone]);
  env.pointCloud={...data,...edit.current};
  const saved=validateDocument(p,v=>v).studio.environments[0];
  const bundle=await twin.open(await twin.pack(saved.pointCloud,saved.tour360,{imports:p.imports,getURL:e=>'data:application/octet-stream,'+e.id}));
  const restored=bundle.restore(await Promise.all(bundle.files.map(async file=>({path:file.name,id:await file.text()}))));
  assert.deepEqual(restored.pointCloud,saved.pointCloud);
  edit.change('reset');assert.deepEqual(edit.current.clip,cloud.full);
  assert.deepEqual(edit.current.barriers,[zone]);assert.deepEqual(edit.current.cuts,[zone]);
});

test('cleanup finds separate 3D islands, protects connected samples and undoes the batch in one step',()=>{
  const xyz=[0,0,0,.01,.01,0,.02,.02,0,.03,.03,0,.04,.04,0,.05,.05,0,.8,.3,0,1,1,0,1,.999,0];
  const points={xyz,count:xyz.length/3,extent:[1,.5,0]};
  const edit=geometry.history(cloud.preset(),points);
  const candidates=geometry.islands(points,edit.coverage);
  assert.deepEqual(candidates.map(c=>c.size),[2,1]);
  const boxes=candidates.map(c=>c.box);
  edit.change('clean',boxes);
  assert.equal(edit.coverage.remaining,6);
  assert.deepEqual(geometry.islands(points,edit.coverage),[]);
  assert.deepEqual(cloud.normalize({...cloud.preset(),...edit.current}).cuts,boxes);
  assert.equal(geometry.selected(points,edit.coverage.flags,boxes[0]),0);
  edit.step(-1);assert.equal(edit.coverage.remaining,9);assert.equal(edit.back,false);
  edit.step(1);edit.change('restore',0);assert.equal(edit.coverage.remaining,8);
  assert.deepEqual(geometry.islands(points,edit.coverage),[candidates[0]]);
});

function meshPanel({gaussian=true,step=30}={}){
  const position=[],color=[],splat=[];
  for(const z of [-.14,.14])for(let y=0;y<=step;y++)for(let x=0;x<=step;x++){
    const u=x/step-.5,v=y/step-.5;
    if(Math.abs(u)<.15&&v<.17)continue;
    position.push(u,v,z);color.push(x*5,y*5,178);
    splat.push(.02,.02,.004,.9,1,0,0,0);
  }
  return {...frame([1000000,0,-.14],[1000001,1,.14]),count:position.length/3,
    position:Float32Array.from(position),color:Uint8Array.from(color),
    gaussian:gaussian?Float32Array.from(splat):undefined};
}
const meshState={volume:{kind:'object',label:'Puerta',size:[1,1,1],center:[0,0,0],yaw:0,views:3,support:25},
  clip:cloud.full,cuts:[]};

test('surface nets preserve two observed layers, a doorway and the original survey offset',()=>{
  for(const gaussian of [true,false]){
    const s=meshPanel({gaussian}),m=reconstruct(s,s,meshState);
    const {positions:p,triangles:t,colors}=m;
    assert.deepEqual(m.center,[0,0,0]);assert.equal(m.scale,1);
    assert.equal(m.components,2);assert(t.length>6000);assert.equal(p.length,colors.length);
    const edges=new Set();
    for(let i=0;i<t.length;i+=3){
      const [a,b,c]=t.subarray(i,i+3);
      for(const [u,v] of [[a,b],[b,c],[c,a]]){
        assert(u*3<p.length&&u!==v);
        assert(Math.abs(Math.abs(p[3*u+2])-.14)<1e-5);
        assert.equal(p[3*u+2],p[3*v+2]);
        assert(!(Math.abs(p[3*u])<.08&&p[3*u+1]<.08));
        const key=u+','+v;
        assert(!edges.has(key));edges.add(key);
      }
    }
    const state={...meshState,clip:[.05,0,0,1,1,1],cuts:[[.72,.4,0,.8,.9,1]]};
    const clipped=reconstruct(s,s,state).positions;
    assert(clipped.length<p.length);
    for(let i=0;i<clipped.length;i+=3){
      assert(clipped[i]>=-.450001);
      assert(!(clipped[i]>.22001&&clipped[i]<.29999&&clipped[i+1]>-.09999&&clipped[i+1]<.39999));
    }
  }
});

test('the 3D eraser is reversible and removes orphan vertices and source photos from GLB copies',async()=>{
  const s=meshPanel(),m=reconstruct(s,s,meshState);
  const cut=meshEdit.trim(m,[[.3,0,.14,.18]]);
  assert(cut.triangles.length<m.triangles.length);
  assert.equal(new Set(cut.triangles).size,cut.positions.length/3);
  assert.equal(meshEdit.trim(m,[]),m);
  assert.throws(()=>meshEdit.objectGlb(meshEdit.trim(m,[[0,0,0,1]]),'Todo','y'),/vacía/);
  const bytes=Buffer.from(await meshEdit.objectGlb(cut,'Puerta','z').arrayBuffer());
  assert.equal(bytes.readUInt32LE(0),0x46546c67);
  assert.equal(bytes.readUInt32LE(8),bytes.length);
  const end=20+bytes.readUInt32LE(12),doc=JSON.parse(bytes.toString('utf8',20,end));
  assert(!doc.images&&!doc.textures);assert.equal(doc.nodes[0].name,'Puerta');
  assert.equal(doc.nodes[0].extras.relativeScale,true);
  assert.equal(doc.nodes[0].extras.observedVertices,0);
  const primitive=doc.meshes[0].primitives[0],a=doc.accessors[primitive.attributes.POSITION];
  assert.equal(doc.accessors[primitive.attributes.COLOR_0].count,a.count);
  assert.equal(a.count,cut.positions.length/3);
  const xyz=new Float32Array(bytes.buffer,bytes.byteOffset+end+8+doc.bufferViews[a.bufferView].byteOffset,a.count*3);
  for(let i=0;i<xyz.length;i+=3){
    assert.equal(xyz[i],cut.positions[i]);assert.equal(xyz[i+1],cut.positions[i+2]);assert.equal(xyz[i+2],-cut.positions[i+1]);
    assert(Math.hypot(xyz[i]-.3,xyz[i+2],xyz[i+1]-.14)>.18);
  }
  assert.equal(doc.accessors[primitive.indices].count,cut.triangles.length);
  const wide=meshEdit.objectGlb({...cut,triangles:Uint32Array.from(cut.triangles)},'Ancha','y');
  const data=Buffer.from(await wide.arrayBuffer());
  const spec=JSON.parse(data.toString('utf8',20,20+data.readUInt32LE(12)));
  assert.equal(spec.accessors[spec.meshes[0].primitives[0].indices].componentType,5125);
});

test('a one-sided crop suggests an outward adjustment in the rotated box frame without changing a mask',()=>{
  const item={...meshState.volume,yaw:90};
  const samples={position:new Float32Array(120)};
  for(let i=0;i<40;i++)samples.position[3*i+2]=-.48;
  const hint=edgeHint(samples,[0,0,0],1,item);
  assert.equal(hint.edge,'X+');assert.equal(hint.percent,100);
  assert.equal(hint.patch.size[0],1.32);
  assert(Math.abs(hint.patch.center[2]+.16)<1e-7);
  assert.deepEqual(item.size,[1,1,1]);assert.deepEqual(item.center,[0,0,0]);
  assert.equal(edgeHint(samples,[0,0,0],1,{...item,mask:{enabled:true}}),undefined);
  for(let i=0;i<20;i++)samples.position[3*i+2]=.48;
  assert.equal(edgeHint(samples,[0,0,0],1,item),undefined);
});

test('calibrated colours reject occlusions, contradictory pixels, behind-camera points and extra photo decodes',async()=>{
  const mesh={positions:Float32Array.of(0,0,0, 0,0,-.3, .25,0,0, 0,0,2),scale:1,center:[0,0,0],step:.01,
    colors:new Uint8Array(12).fill(60)};
  const view={pos:[0,0,1],right:[1,0,0],up:[0,1,0],lens:[1,1]};
  let calls=0;
  await refineColors(mesh,Array.from({length:8},()=>({...view})),async()=>{
    calls++;
    const data=new Uint8Array(64*64*4);
    for(let i=0;i<data.length;i+=4)data.set([80,75,65,255],i);
    data.set([255,255,255,255],4*(32*64+40));
    return {width:64,height:64,data};
  });
  assert.equal(calls,3);assert.equal(mesh.painted,1);
  assert(mesh.colors[0]>60&&mesh.colors[0]<80);
  assert.deepEqual(mesh.colors.slice(3),new Uint8Array(9).fill(60));
  const before=mesh.colors.slice();
  await refineColors(mesh,[view],async()=>undefined);
  assert.equal(mesh.painted,0);assert.deepEqual(mesh.colors,before);
});

test('mesh generation rejects lines and insufficient evidence instead of returning a closed box',()=>{
  const s=meshPanel({gaussian:false});
  s.position.fill(0);
  assert.throws(()=>reconstruct(s,s,meshState),/continua/);
  for(let i=0;i<s.count;i++)s.position[3*i]=i/s.count-.5;
  assert.throws(()=>reconstruct(s,s,meshState),/continua/);
});

test('oriented scan selections round-trip as data-only edits across the project and .stwin',async()=>{
  const p=project(),env=p.studio.environments[0];
  const item={kind:'object',center:[.2,-.1,0],size:[.4,.3,.1],yaw:90,label:'Mesa de apoyo',locked:true,visible:false,views:6,support:44,
    mesh:{detail:'fine',cleanup:true,smooth:1,erase:[[.15,0,0,.03]]}};
  for(const bad of [{detail:'8k'},{photos:'yes'},{cleanup:1},{smooth:-1},{erase:[[0,0,0,0]]},{erase:Array(65).fill([0,0,0,.1])},{erase:[[NaN,0,0,.1]]}])
    assert.throws(()=>cloud.volume({...item,mesh:{...item.mesh,...bad}}));
  env.pointCloud.volumes=[{...item,extra:'discard'}];
  const saved=validateDocument(p,v=>v).studio.environments[0];
  assert.deepEqual(saved.pointCloud.volumes,[item]);
  const bundle=await twin.open(await twin.pack(saved.pointCloud,saved.tour360,{imports:p.imports,getURL:e=>'data:application/octet-stream,'+e.id}));
  const restored=bundle.restore(await Promise.all(bundle.files.map(async f=>({path:f.name,id:await f.text()}))));
  assert.deepEqual(restored.pointCloud.volumes,[item]);
  const contains=cloud.volumeFilter(item);
  assert(contains(.2,-.1,.18));assert(!contains(.38,-.1,0));
  for(const bad of [{support:5},{views:1},{size:[1,0,1]},{visible:0},{kind:'unknown'},{locked:'1'},
    {label:'<img>'},{yaw:NaN},{center:[0,Infinity,0]}])
    assert.throws(()=>cloud.normalize({...env.pointCloud,volumes:[{...item,...bad}]}));
  assert.throws(()=>cloud.normalize({...env.pointCloud,volumes:Array(33).fill(item)}));
});

test('visual hull stays anchored while the selection changes and can be disabled for full-box export',async()=>{
  const frame={center:[0,0,0],size:[1,1,1],yaw:90};
  const raw=Buffer.alloc(1728);raw.fill(255,0,864);
  const mask={...frame,bits:raw.toString('base64'),views:3,enabled:true};
  const source={...frame,label:'Planta',kind:'object',views:4,support:47,mask};
  const item=cloud.volume(source);
  const select=cloud.volumeFilter(item);
  assert(select(-.2,0,0));assert(!select(.2,0,0));
  const moved=cloud.volume({...item,center:[.2,0,0],yaw:0});
  assert(cloud.volumeFilter(moved)(-.1,0,0));assert(!cloud.volumeFilter(moved)(.1,0,0));
  const box=cloud.volume({...item,mask:{...mask,enabled:false}});
  assert(cloud.volumeFilter(box)(.2,0,0));
  assert.deepEqual(cloud.normalize({asset:'scan',volumes:[item]}).volumes[0].mask,mask);
  for(const bad of [{views:1},{views:5},{bits:'x'},{bits:'.'.repeat(2304)},{enabled:1},{center:[0,null,0]}])
    assert.throws(()=>cloud.volume({...item,mask:{...mask,...bad}}));
  const header=Buffer.from('ply\nformat binary_little_endian 1.0\nelement vertex 4\nproperty float x\nproperty float y\nproperty float z\nend_header\n');
  const bytes=Buffer.alloc(48);
  for(let i=0;i<4;i++)bytes.writeFloatLE(i-1.5,i*12);
  const file=new Blob([header,bytes]),meta=await parsePly(Buffer.concat([header,bytes]),2);
  const copy=volume=>geometry.filteredPLY({file},meta,{clip:cloud.full,cuts:[],volume},new AbortController().signal);
  const out=Buffer.from(await (await copy(item)).arrayBuffer());
  assert.deepEqual(out,Buffer.concat([Buffer.from(header.toString().replace('vertex 4','vertex 2')),bytes.subarray(0,24)]));
  assert.deepEqual(Buffer.from(await (await copy(box)).arrayBuffer()),Buffer.concat([header,bytes]));
});

test('filtered PLY copies every kept source record including unsampled vertices, precision and custom attributes',async()=>{
  for(const little of [true,false]){
    const header=Buffer.from('ply\r\nformat binary_'+(little?'little':'big')+'_endian 1.0\r\ncomment campaña\r\nelement vertex 11\r\nproperty double x\r\nproperty float y\r\nproperty float z\r\nproperty uchar quality\r\nend_header\r\n');
    const bytes=Buffer.alloc(17*11),d=new DataView(bytes.buffer,bytes.byteOffset);
    for(let i=0;i<11;i++){d.setFloat64(i*17,9800000+i*.003,little);d.setUint8(i*17+16,200+i);}
    const source=new Blob([header,bytes]),meta=await parsePly(Buffer.concat([header,bytes]),2);
    const settings={clip:[.15,0,0,.76,1,1],cuts:[[.35,0,0,.55,1,1]]};
    const controller=new AbortController(),signal=controller.signal;
    await assert.rejects(geometry.filteredPLY({file:source},meta,settings,signal,()=>{},12),/Reduce la caja/);
    const file=await geometry.filteredPLY({file:source},meta,settings,signal);
    const out=Buffer.from(await file.arrayBuffer());
    assert.equal((await parsePly(out)).count,4);
    const expected=Buffer.concat([Buffer.from(header.toString().replace('vertex 11','vertex 4')),bytes.subarray(34,68),bytes.subarray(102,136)]);
    assert.deepEqual(out,expected);
    const volume={center:[.15,0,0],size:[.01,.2,.12],yaw:90};
    const part=await geometry.filteredPLY({file:source},meta,{...settings,volume},signal);
    assert.deepEqual(Buffer.from(await part.arrayBuffer()),Buffer.concat([
      Buffer.from(header.toString().replace('vertex 11','vertex 2')),bytes.subarray(102,136)]));
    await assert.rejects(geometry.filteredPLY({file:source},meta,{clip:cloud.full,cuts:[cloud.full]},signal),/no tendría puntos/);
    await assert.rejects(geometry.filteredPLY({file:source.slice(0,-1)},meta,settings,signal),/sin caras/);
    const face=new Blob([header.toString().replace('end_header','element face 1\nend_header'),bytes]);
    await assert.rejects(geometry.filteredPLY({file:face},meta,settings,signal),/sin caras/);
    controller.abort();await assert.rejects(geometry.filteredPLY({file:source},meta,settings,signal),{name:'AbortError'});
  }
});

test('touch selection rolls back on a pinch or interrupted drag and leaves ordinary taps intact',()=>{
  const resize=globalThis.ResizeObserver,win=globalThis.window;
  try{
    globalThis.window={devicePixelRatio:1};
    globalThis.ResizeObserver=class {observe(){} disconnect(){}};
    const canvas={parentElement:{clientWidth:300,clientHeight:200},setPointerCapture(){},
      getContext:()=>({setTransform(){},clearRect(){}}),getBoundingClientRect:()=>({left:0,top:0})};
    const event=(pointerId,clientX,clientY)=>({pointerId,clientX,clientY,button:0});
    const taps=[];
    let draft=null;
    const view=captureSurface.viewport(canvas,()=>{},(x,y)=>taps.push([x,y]),()=>true,
      (x,y)=>({move:(a,b)=>{draft=[x,y,a,b];},cancel:()=>{draft=null;}}));
    view.reset({width:300,height:200});
    canvas.onpointerdown(event(1,20,20));canvas.onpointermove(event(1,22,21));
    assert.equal(draft,null);canvas.onpointerup(event(1,21,21));
    assert.deepEqual(taps,[[21,21]]);
    canvas.onpointerdown(event(2,10,10));canvas.onpointermove(event(2,70,90));
    assert.deepEqual(draft,[10,10,70,90]);
    canvas.onpointerdown(event(3,100,110));canvas.onpointermove(event(3,150,160));
    canvas.onpointerup(event(3,150,160));canvas.onpointerup(event(2,70,90));
    assert.equal(draft,null);assert.equal(taps.length,1);
    view.zoom(0);canvas.onpointerdown(event(4,18,23));canvas.onpointermove(event(4,60,70));
    canvas.onpointercancel(event(4,60,70));assert.equal(draft,null);
    canvas.onpointerdown(event(5,18,23));canvas.onpointermove(event(5,60,70));canvas.onpointerup(event(5,61,75));
    assert.deepEqual(draft,[18,23,61,75]);assert.equal(taps.length,1);view.disconnect();
  }finally{
    if(resize===undefined)delete globalThis.ResizeObserver;else globalThis.ResizeObserver=resize;
    if(win===undefined)delete globalThis.window;else globalThis.window=win;
  }
});

test('the editor limits history and respects the exclusion and collision budgets without mutating the source',()=>{
  const points={count:10,xyz:Array.from({length:10},(_,i)=>[i/10,.25,.5]).flat()};
  const data=cloud.normalize({asset:'scan',collisions:false}),edit=geometry.history(data,points);
  const zone=i=>[i/10,0,0,i/10+.05,1,1];
  assert.throws(()=>edit.change('barrier',zone(0)),/colisiones/);
  for(let i=0;i<8;i++)edit.change('hide',zone(i));
  assert.throws(()=>edit.change('hide',zone(8)),/ocho/);
  assert.equal(edit.coverage.remaining,2);assert.equal(data.cuts.length,0);
  edit.change('hide',[0,0,0,.82,1,1]);assert.equal(edit.current.cuts.length,1);
  edit.step(-1);assert.equal(edit.current.cuts.length,8);
  const next=geometry.history({...data,collisions:true},points);
  for(let i=0;i<32;i++)next.change('barrier',[0,0,0,.01+i/100,1,1]);
  assert.throws(()=>next.change('barrier',zone(5)),/32/);
  for(let i=0;i<55;i++)next.change('clip',[0,0,0,1,1,.6+i/200]);
  let undo=0;
  while(next.back){next.step(-1);undo++;}
  assert.equal(undo,50);assert(next.forward);
});

test('multi-block PLY export reads bounded chunks and honors abort before the next read',async()=>{
  const n=80000;
  const header=Buffer.from('ply\nformat binary_little_endian 1.0\nelement vertex '+n+'\nproperty float x\nproperty float y\nproperty float z\nproperty uchar red\nproperty uchar green\nproperty uchar blue\nend_header\n');
  const data=Buffer.alloc(n*15);
  for(let i=0;i<n;i++)data.writeFloatLE(i,15*i);
  const file=new Blob([header,data]),meta={...frame([0,0,0],[n-1,0,0]),count:n,bytes:file.size};
  const controller=new AbortController(),state={clip:[.5,0,0,1,1,1],cuts:[]};
  const progress=[];
  const result=await geometry.filteredPLY({file},meta,state,controller.signal,f=>progress.push(f));
  assert(progress.length>1);assert.equal(progress.at(-1),1);
  assert.equal(result.size,header.length+15*n/2);
  assert.deepEqual(Buffer.from(await result.slice(-45).arrayBuffer()),data.subarray(-45));
  await assert.rejects(geometry.filteredPLY({file},{...meta,bytes:1},state,controller.signal),/cambió/);
  await assert.rejects(geometry.filteredPLY({file},meta,state,controller.signal,()=>controller.abort()),{name:'AbortError'});
});

test('Studio rides the registered bend in both directions and never animates through a gap',async t=>{
  const {Photogrammetry}=await import('../../packages/render-three/src/Photogrammetry.js');
  const {PerspectiveCamera}=await import('three');
  const camera=new PerspectiveCamera(50,1.65,.00025,50);
  const view=x=>({pos:[x,0,0],target:[x,0,-.08],lens:[.52,.66]});
  const views=[view(0),view(.04),view(.6)];
  views[1].cameraPath=[[0,0,0,0,0,-1],[.02,.03,0,0,0,-1],[.04,0,0,0,0,-1]];
  const engine=Object.assign(Object.create(Photogrammetry.prototype),{
    camera,tiles:new Map(),settings:{views},clearMovement(){},
    control:{target:new Vector3(),update(){camera.lookAt(this.target);}}
  });
  const previous=globalThis.matchMedia;
  t.after(()=>{if(previous)globalThis.matchMedia=previous;else delete globalThis.matchMedia;});
  globalThis.matchMedia=()=>({matches:false});
  const run=()=>{
    let clock=performance.now()+200,maxY=0;
    let fov;
    for(let i=0;i<300&&engine.motion;i++){
      engine.motion(clock);clock+=i===2?2000:37;
      maxY=Math.max(camera.position.y,maxY);
      assert(camera.position.x<=.04||camera.position.x===.6);
      fov??=camera.fov;
      assert.equal(camera.fov,fov);
    }
    assert.equal(engine.motion,null);
    assert(maxY>.028&&maxY<=.03);
  };
  engine.fly(views[0],false);
  const fov=camera.fov;
  engine.fly(views[1]);run();
  assert.equal(camera.fov,fov);
  assert.deepEqual(engine.pose().lens,views[1].lens);
  assert.deepEqual(camera.position.toArray(),views[1].pos);
  engine.fly(views[0]);run();
  assert.deepEqual(camera.position.toArray(),views[0].pos);
  engine.fly(views[2]);
  assert.equal(engine.motion,null);
  assert.deepEqual(camera.position.toArray(),views[2].pos);
  let finished=0;
  engine.sweep(views,()=>finished++);
  run();
  assert.equal(finished,1);
  assert.deepEqual(camera.position.toArray(),views[2].pos);
});
