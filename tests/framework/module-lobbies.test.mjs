import test from 'node:test';
import assert from 'node:assert/strict';
import {exhibitMounts,studioWall,routeDoors,lab} from '../../packages/navigation-ui/LobbyLayout.js';
import {runSectorExample} from '../../apps/sector-demo/index.mjs';
import {sectorModules} from '../../modules/catalog.js';
import {stationSlots,destinations,lobbies,lobbyFor,hallId} from '../../modules/lobbies.js';
import {createWelcomeNavigation} from '../../apps/public-viewer/WelcomeNavigation.mjs';
import {PUBLIC_SCENE_IDS} from '../../apps/public-viewer/GalleryData.mjs';
import {openArtActivity} from '../../packages/tools/collaboration/src/WorkshopActivity.js';

test('la mesa en XR conserva el seguimiento de la cabeza y restaura el montaje de la pizarra',async t=>{
  const {lobbyMeeting}=await import('../../packages/navigation-ui/LobbyMeeting.js');
  const T=await import('three');
  const old=globalThis.document;
  t.after(()=>{if(old)globalThis.document=old;else delete globalThis.document;});
  const paint={
    fillRect(){},strokeRect(){},fillText(){},save(){},restore(){},translate(){},scale(){},
    createRadialGradient:()=>({addColorStop(){}}),putImageData(){},
    createImageData:(w,h)=>({data:new Uint8ClampedArray(4*w*h)})
  };
  globalThis.document={createElement:()=>({getContext:()=>paint})};
  const rig=new T.Group(),head=new T.PerspectiveCamera(),node=new T.Group(),frame=new T.Group();
  rig.position.set(1.7,.02,1.1);rig.rotation.y=.7;rig.add(head);
  head.position.set(.35,1.59,-.19);head.rotation.set(-.08,-.9,.14,'YXZ');
  const start=rig.position.clone(),facing=rig.quaternion.clone(),tracked=head.quaternion.clone();
  node.position.set(-4,1.53,-5.6);node.rotation.y=Math.PI/2;node.scale.setScalar(1.1);
  frame.position.x=.31;node.add(frame);node.updateWorldMatrix(true,true);
  const before=frame.matrixWorld.clone(),nodes=new Map(),studio={editor:{active:false},client:{},message(){}};
  const view={nodes,studio};
  nodes.set('surface:board:custom-museum-board',{node,frame,bar:{mode:'open',setMode(mode){this.mode=mode;}},deck:{view}});
  const screen={frame:{visible:true}};
  nodes.set('surface:browser:custom-museum-presentation',screen);
  const ctx={cameraRig:rig,camera:new T.PerspectiveCamera(),vrMode:true,
    renderer:{xr:{isPresenting:true,getCamera(){head.updateWorldMatrix(true,false);return head;}}},
    workshop:{view,studio,mode:'select'}};
  const meeting=lobbyMeeting(ctx,new T.Group(),()=>{},()=>{},'#eeaa44');
  for(let i=0;i<4;i++){
    meeting.sit(i);
    const {x,z}=meeting.seat;
    assert(!screen.frame.visible);
    for(const team of [false,true,false]){
      meeting.turn(team);meeting.tick(true);
      const eye=head.getWorldPosition(new T.Vector3());
      assert(eye.distanceTo(new T.Vector3(x,1.26,z))<1e-6);
      assert(head.quaternion.equals(tracked));
      assert(frame.getWorldPosition(new T.Vector3()).distanceTo(new T.Vector3(-4.79,1.82,-.85))<1e-6);
    }
    meeting.leave();
    assert(screen.frame.visible&&frame.matrixAutoUpdate&&frame.matrixWorld.equals(before));
    assert(rig.position.equals(start)&&rig.quaternion.equals(facing));
  }
});

test('the portable Arts project and the public room use the same exercises',async()=>{
  const run=await runSectorExample('artes');
  assert.deepEqual(run.result,lobbyFor('artes').activities);
  assert.deepEqual(run.status.modules.map(m=>m.id),['sector.arts']);
  assert.deepEqual(run.status.functions.map(f=>f.id),['arts.atelier']);
});

test('each lobby maps to an installed sector and only approved scenes, with shared stations',()=>{
  const ids=new Set();
  for(const profile of lobbies){
    assert.ok(!ids.has(profile.id));ids.add(profile.id);
    assert.ok(sectorModules.some(m=>m.id===profile.sector));
    assert.equal(profile.scene,hallId);
    const entries=destinations(profile);
    assert.equal(entries.length,new Set(entries.map(item=>item.id)).size);
    for(const tool of ['web','board'])assert.equal(entries.filter(item=>item.tool===tool).length,1);
    for(const item of entries)if(item.scene)assert.ok(PUBLIC_SCENE_IDS.includes(item.scene));
  }
  assert.equal(destinations(lobbyFor('turismo')).filter(i=>i.tool==='cloud').length,3);
  assert.equal(lobbyFor('artes',{sketch:false}),undefined);
  assert.equal(lobbyFor('turismo',{tour360:false}),undefined);
  assert.deepEqual(destinations(lobbyFor('industria'),{meter:false,sketch:false}).map(r=>r.tool),['warehouse','web']);
  assert.deepEqual(destinations(lobbyFor('artes'),{sketch:false}),[]);
});

test('module links only load Hello and replace one active renderer on warehouse transfers',async()=>{
  const calls=[],paths=[];
  const nav=createWelcomeNavigation({
    demoIds:PUBLIC_SCENE_IDS,showScreen(){},writeHistory:(hash,mode)=>paths.push([hash,mode]),
    startDemo:async(current,id,p)=>{calls.push([id,p?.id]);return {};},
    stopDemo:async()=>calls.push('stop')
  });
  assert.equal(await nav.openDemo(hallId,'../example'),false);
  assert.equal(await nav.openDemo('vr-robot-dispatch','artes'),false);
  assert.deepEqual(calls,[]);
  assert.ok(await nav.initial('#demostracion/artes'));
  assert.equal(await nav.openDemo(hallId),false);
  assert.equal(await nav.changeDemo('unknown'),false);
  assert.ok(await nav.changeDemo('vr-robot-dispatch'));
  assert.ok(await nav.changeDemo(hallId,'industria'));
  assert.deepEqual(calls,['stop',[hallId,'artes'],'stop',['vr-robot-dispatch',undefined],'stop',[hallId,'industria']]);
  assert.deepEqual(paths,[['#demostracion/artes','push'],['#demostracion/vr-robot-dispatch','replace'],['#demostracion/industria','replace']]);
  await nav.dispose();
});

function fixture(){
  const w={ctx:{vrMode:false},editable:true,sketchEnabled:true,items:[],syncContext(){},
    art:{create(format,label){w.items.push({canvasFormat:format,label,id:'first'});},
      focus(id){w.focus=id;},openStudy(){w.items.push({canvasFormat:'landscape',label:'El lago al atardecer',id:'study'});}},
    setMode(mode){w.mode=mode;},setBrush(brush){w.brush=brush;},setSurfaceMode(value){w.surface=value;},
    xrTools:{open(page){w.menu=page;}}};
  return w;
}
test('portrait and landscape resume their existing canvases and the Angel binds paint to the mesh in XR',async()=>{
  const w=fixture(),[portrait,angel,study]=lobbyFor('artes').activities;
  for(const item of [portrait,study,portrait,study])await openArtActivity(w,item);
  assert.equal(w.items.length,2);
  assert.equal(w.focus,'study');
  w.ctx.vrMode=true;
  await openArtActivity(w,angel);
  assert.deepEqual([w.menu,w.mode,w.surface,w.brush],['sketch','pen3d',true,'oil']);
});
test('a disabled workshop, observer or cancelled visit cannot create a board',async()=>{
  const w=fixture(),[portrait]=lobbyFor('artes').activities;
  w.editable=false;await assert.rejects(openArtActivity(w,portrait));
  w.editable=true;w.sketchEnabled=false;await assert.rejects(openArtActivity(w,portrait));
  w.sketchEnabled=true;await openArtActivity(w,portrait,()=>false);
  assert.deepEqual(w.items,[]);
});

test('physical doors and plinths keep their destinations across feature changes',()=>{
  const ids=(profile,options)=>stationSlots(lobbyFor(profile),options).map(item=>item?.id);
  assert.deepEqual(ids('artes'),['retrato','angel','paisaje']);
  assert.deepEqual(ids('turismo'),['galeria','plaza','interior']);
  assert.deepEqual(ids('industria'),['bodega','medicion','web']);
  assert.deepEqual(ids('industria',{meter:false}),['bodega',undefined,'web']);
  assert.deepEqual(ids('turismo',{tour360:false}),[undefined,undefined,undefined]);
  for(const item of lobbies){
    assert.ok(item.heading&&item.subtitle);
    assert.ok(item.welcome && item.welcome.length<=140);
    for(const id of [...item.stations,...(item.id==='turismo'?['museum','tower','lake']:['board'])]){
      assert.ok(item.guide[id] && item.guide[id].length<=155, item.id+' / '+id);
    }
    assert.ok(ids(item.id).every(Boolean));
  }
});

test('la circulación queda libre y cada pieza tiene su propia vista en las ocho combinaciones de puertas',()=>{
  for(let mask=0;mask<8;mask++){
    const doors=[1,2,4].map(bit=>mask&bit?{id:String(bit)}:undefined);
    const layout={doors:doors.slice()};
    routeDoors(layout,{});
    assert.deepEqual(layout.doors.filter(Boolean).sort((a,b)=>a.id-b.id),doors.filter(Boolean));
    if(mask!==7)assert.equal(layout.doors[0],undefined);
    const row=exhibitMounts(layout.doors,[true,false,true]);
    assert.deepEqual(row.map(m=>m.bubble),[true,false,true]);
    for(const [i,m] of row.entries()){
      assert(Math.abs(m.x)>4.5 || m.z>5.6);
      const x=m.x+1.97*Math.sin(m.yaw),z=m.z+1.97*Math.cos(m.yaw);
      assert(x>-5 && x<11.5 && z>-6.8 && z<6.3);
      assert(Math.hypot(m.x-lab.position[0],m.z-lab.position[2])>1.5);
      for(const other of row.slice(i+1))assert(Math.hypot(m.x-other.x,m.z-other.z)>5);
    }
  }
  const egypt=exhibitMounts([],[],true);
  assert(egypt.every(m=>m.z<4));
});

test('la bodega usa el acceso posterior y se respetan las salas con museo o galería',()=>{
  const cargo={tool:'warehouse'},layout={doors:[cargo,undefined,undefined]};
  routeDoors(layout,{museum:true});
  assert.equal(layout.doors[0],cargo);
  routeDoors(layout,{gallery:{wideRear:true}});
  assert.equal(layout.doors[1],cargo);
  layout.doors=[cargo,undefined,undefined];
  routeDoors(layout,{});
  assert.equal(layout.doors[2],cargo);
});

test('el vídeo y la pizarra tienen paños independientes del laboratorio a escala',()=>{
  for(const door of [false,true])for(const museum of [false,true]){
    const {web,span,identity,board}=studioWall(door,museum);
    const [x,y]=web.position;
    assert(web.width+.35<span && y-web.width*9/32>.7);
    assert(Math.abs(x+span/2-identity.x+identity.width/2)<1e-6);
    if(door)assert(x-span/2>=-1.05);
    assert.equal(board.width,museum?2.64:3.06);
    if(museum)assert.equal(board.bench,undefined);
    else assert(board.bench.position[0]-board.position[0]>12);
  }
});

test('la ampliación respeta el margen de teletransporte, la escala del GLB y el regreso a Hello',async()=>{
  const {adaptHall}=await import('../../packages/navigation-ui/LobbyBodies.js');
  const T=await import('three');
  const root=new T.Group();
  function edge(name,x,scale){
    const shape=new T.BufferGeometry();
    shape.setAttribute('position',new T.Float32BufferAttribute([6/scale,0,0,x/scale,0,0,x/scale,0,3],3));
    shape.setIndex([0,1,2]);
    const mesh=new T.Mesh(shape,new T.MeshBasicMaterial());
    mesh.name=name;mesh.scale.x=scale;root.add(mesh);
    return {mesh,shape};
  }
  const wall=edge('hall',8.30,1),floor=edge('teleport',7.68,.1);
  for(let pass=0;pass<2;pass++){
    const restore=adaptHall(root);
    for(const {mesh,shape} of [wall,floor]){
      const target=mesh.geometry.attributes.position;
      assert.notEqual(mesh.geometry,shape);
      assert.equal(target.getX(0)*mesh.scale.x,6);
      const dx=(target.getX(1)-shape.attributes.position.getX(1))*mesh.scale.x;
      assert(Math.abs(dx-3.6)<.00001);
    }
    restore();
    assert.equal(wall.mesh.geometry,wall.shape);
    assert.equal(floor.mesh.geometry,floor.shape);
  }
});
