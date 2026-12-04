import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import createFixture from '../support/public-demo-fixture.cjs';
import EquipmentTablet from '../../modules/logistica-industrial/functions/equipamiento/runtime/EquipmentTablet.js';
import EquipmentProximity from '../../modules/logistica-industrial/functions/equipamiento/runtime/EquipmentProximity.js';
import catalog from '../../modules/logistica-industrial/functions/equipamiento/schema/equipmentDesign.cjs';
import vehicles from '../../modules/logistica-industrial/functions/montacargas/schema/vehicles.js';
import AgentController from '../../packages/assistant-core/AgentController.js';
import {captureSimulation,restoreSimulation} from '../../modules/logistica-industrial/runtime/SimulationCheckpoint.js';

function station(t) {
  const f=createFixture({manual:true});
  t.after(()=>f.close());
  const storage=new Map();
  const terminal={
    ctx:f.ctx,runtime:f.runtime,operations:f.operations,manifest:{roomId:'hall'},controller:{current:()=>true,options:{}},
    opened:true,canOperate:()=>true,dom:{defaultView:{localStorage:{getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v)}}},
    refresh(){this.pages=this.equipment.pages();}
  };
  f.ctx.camera=new f.THREE.PerspectiveCamera();
  f.root.add(f.ctx.camera);
  terminal.equipment=new EquipmentTablet(terminal);
  terminal.refresh();
  return {f,terminal,tablet:terminal.equipment};
}

test('the demo tablet detects nearby native equipment and does not steal a pinned view',t=>{
  const {tablet,f}=station(t);
  const robot=tablet.units().find(r=>r.components.robot);
  f.ctx.camera.position.copy(robot.object.position);
  assert.equal(tablet.observe(),true);
  assert.equal(tablet.focus,robot.id);
  assert.equal(tablet.observe(),false);
  const nearby=tablet.pages().find(page=>page.name==='Equipo cercano');
  assert.ok(nearby.lines.includes(robot.object.name));
  tablet.selectTarget(robot.id);
  f.ctx.camera.position.set(40,1,40);
  tablet.observe();
  assert.equal(tablet.focus,robot.id);
  tablet.follow=true;
  tablet.observe();
  assert.equal(tablet.target(),null);
});

test('standing in a floor bay finds physical equipment at your side without aiming and returns to the bay when it moves away',()=>{
  const proximity=new EquipmentProximity(),head=new THREE.PerspectiveCamera();
  head.position.y=1.6;
  head.updateWorldMatrix(true,false);
  const floor={id:'bay',object:new THREE.Mesh(new THREE.BoxGeometry(4,.02,4)),components:{palletQueue:{}}};
  const vehicle={id:'vehicle',object:new THREE.Mesh(new THREE.BoxGeometry(.5,2,1)),components:{vehicle:{}}};
  vehicle.object.position.set(2.4,1,0);
  assert.equal(proximity.nearest([floor,vehicle],head,null,floor.id),vehicle.id);
  vehicle.object.position.x=5;
  assert.equal(proximity.nearest([floor,vehicle],head,null,vehicle.id),floor.id);
});

test('opening beside the dispatch bay selects the aimed forklift and offers its installed properties and replacements',async t=>{
  const {tablet,f,terminal}=station(t),camera=f.ctx.camera;
  const vehicle=tablet.units().find(r=>r.components.vehicle);
  const robot=tablet.units().find(r=>r.components.robot);
  const aim=vehicle.object.getWorldPosition(new f.THREE.Vector3());
  aim.y+=1;
  camera.position.copy(vehicle.object.position).add(new f.THREE.Vector3(-1.8,1.5,1.7));
  camera.lookAt(aim);
  tablet.selectTarget(robot.id);
  tablet.beginProximity();
  assert.equal(tablet.observe(),true);
  assert.equal(tablet.focus,vehicle.id);
  const nearby=tablet.pages().find(page=>page.name==='Equipo cercano');
  assert.equal(tablet.visuals(nearby)[0].record.object,vehicle.object);
  assert.equal(nearby.singlePage,true);
  assert.ok(nearby.lines.some(line=>/elevación/i.test(line)));
  const actions=tablet.controls(nearby);
  actions.find(action=>action.label==='Ver propiedades').run();
  const properties=tablet.editPage();
  assert.ok(properties.lines.some(line=>/elevación/i.test(line)));
  assert.ok(properties.lines.length>7,'Desktop shows the entire property sheet in a single scrollable view.');
  properties.actions.find(action=>action.label==='Volver al equipo').run();
  assert.equal(tablet.mode,'overview');

  // Using XR head and wrist coordinates must work with the base camera elsewhere.
  const head=new f.THREE.PerspectiveCamera(),wrist=new f.THREE.Group();
  head.position.copy(camera.position);wrist.position.copy(camera.position);wrist.position.y-=.45;
  f.root.add(head,wrist);head.lookAt(aim);head.updateWorldMatrix(true,false);
  camera.position.set(40,1,40);f.ctx.vrMode=true;
  f.ctx.renderer={xr:{getCamera:()=>head}};terminal.tablet=wrist;
  tablet.beginProximity();assert.equal(tablet.observe(),true);assert.equal(tablet.focus,vehicle.id);
  const xrNear=tablet.pages().find(page=>page.name===nearby.name);
  const xrActions=tablet.controls(xrNear);
  assert.ok(xrActions.filter(a=>a.modelId).every(a=>a.modelId.startsWith('equipment.vehicle.')));
  const i=xrActions.findIndex(action=>action.modelId==='equipment.vehicle.pallet-truck-manual');
  assert.notEqual(i,-1);
  assert.equal(tablet.press(xrNear,35+i%3*286,245+Math.floor(i/3)*Math.min(65,210/Math.ceil(xrActions.length/3))),true);
  assert.equal(f.runtime.records.get(vehicle.id).object,vehicle.object);
  assert.match(tablet.statusFor(tablet.editPage()),/reinician las cargas y los contadores/);
  await tablet.editPage().actions.find(action=>action.label==='Confirmar cambio').run();
  assert.equal(f.runtime.records.get(vehicle.id).components.vehicle.config.variant,'pallet-truck-manual');
  assert.equal(f.runtime.records.get(robot.id).object,robot.object);
});

test('Jarvis plans, native models, saved alternatives and shared checkpoints use the same design',async t=>{
  const {tablet,f,terminal}=station(t),rt=f.runtime;
  const robot=tablet.units().find(r=>r.components.robot);
  const vehicle=tablet.units().find(r=>r.components.vehicle);
  const rack=tablet.units().find(r=>tablet.target(r.id).kind==='palletQueue');
  const original=robot.object;
  const vehicleVariant=vehicle.components.vehicle.config.variant,rackSystem=rack.components.palletQueue.config.rackSystem;
  assert.match(tablet.command('Cambia el robot por un SCARA'),/incompatible/i);
  assert.match(tablet.command('Cambia el robot por un montacargas retráctil'),/incompatible/i);
  const suggestions=tablet.command('¿Qué modelos compatibles hay para el robot?');
  assert.match(suggestions,/paletizador/i);
  assert.doesNotMatch(suggestions,/SCARA/i);
  assert.equal(tablet.draft.edits.length,0);
  assert.match(tablet.command('Cambia el robot por un paletizador'),/preparada/i);
  assert.match(tablet.command('Cambia la herramienta del robot por una pinza'),/preparada/i);
  assert.match(tablet.command('Ajusta la velocidad del robot a 0.8'),/preparada/i);
  assert.match(tablet.command('Cambia el montacargas por una estantería selectiva'),/incompatible/i);
  assert.throws(()=>tablet.stage({id:rack.id,kind:'palletQueue',model:'equipment.storage.double-deep'}),/incompatible/i);
  const before=JSON.stringify(tablet.draft);
  assert.match(tablet.command('Ajusta la velocidad del robot a 700'),/entre/);
  assert.equal(JSON.stringify(tablet.draft),before);
  assert.equal(rt.records.get(robot.id).object,original);
  assert.match(tablet.command('Guarda el diseño como Turno de prueba'),/guardado/i);
  assert.equal(new EquipmentTablet(terminal).saved[0].name,'Turno de prueba');
  await tablet.apply();
  const live=()=>rt.records.get(robot.id).components.robot.config;
  assert.equal(live().variant,'palletizer');
  assert.equal(live().operation,'palletize');
  assert.equal(live().sourceId,robot.components.robot.config.sourceId);
  assert.equal(live().outputId,robot.components.robot.config.outputId);
  assert.equal(live().catalogueToolId,'equipment.tool.parallel-gripper');
  assert.equal(live().speed,0.8);
  assert.equal(rt.records.get(vehicle.id).components.vehicle.config.variant,vehicleVariant);
  assert.equal(rt.records.get(rack.id).components.palletQueue.config.rackSystem,rackSystem);
  const saved=captureSimulation(rt);
  assert.equal(saved.equipmentDesign.name,'Turno de prueba');
  tablet.session.select(null,'hall');
  rt.start('hall');
  assert.equal(rt.records.get(robot.id).object,original);
  restoreSimulation(rt,saved);
  assert.equal(live().variant,'palletizer');
  assert.equal(tablet.session.active.name,'Turno de prueba');
  f.ctx.studio={room:{role:'participant'}};
  assert.match(tablet.command('Cambia el robot por un delta'),/anfitrión/);
  await assert.rejects(()=>tablet.apply(),/anfitrión/);
});

test('Jarvis replaces the actual demo forklift and the tablet can restore it at the same station',async t=>{
  const {tablet,f}=station(t);
  const vehicle=tablet.units().find(r=>r.components.vehicle);
  const robot=tablet.units().find(r=>r.components.robot);
  const id=vehicle.id,originalVariant=vehicle.components.vehicle.config.variant;
  const agent=new AgentController({registry:{},getSnapshot:()=>({available:true,editable:false,identity:'demo',roomId:'hall'}),
    transport:{ready(){assert.fail('Native design commands must work offline.');}}});
  t.after(()=>agent.dispose());
  agent.designCommand=query=>tablet.command(query);
  const ask=async query=>(await agent.ask(query,{speak:false})).text;
  const current=()=>f.runtime.records.get(id);
  tablet.selectTarget(robot.id);
  assert.match(await ask('¿Puedo cambiar el montacargas por una transpaleta manual?'),/transpaleta manual/i);
  assert.equal(tablet.draft.edits.length,0);
  assert.match(await ask('Cambia el montacargas por otro equipo'),/puedes elegir.*transpaleta manual/i);
  assert.equal(tablet.mode,'models');
  assert.match(await ask('La transpaleta manual'),/preparada.*transpaleta manual/i);
  assert.equal(current().object,vehicle.object);
  const request='Puedes cambiar al del montacarril que está actualmente a un transpaleta manual.';
  assert.match(await ask(request),/preparada.*transpaleta manual/i);
  assert.equal(tablet.focus,id);
  assert.equal(current().object,vehicle.object);
  f.ctx.drivingVehicle=true;
  assert.match(await ask('Confirmar cambio'),/baja del vehículo/i);
  f.ctx.drivingVehicle=null;
  assert.match(await ask('Confirmar cambio'),/cambio aplicado.*transpaleta manual/i);
  assert.notEqual(current().object,vehicle.object);
  assert.equal(current().object.name,'Transpaleta manual');
  assert.equal(current().components.vehicle.config.variant,'pallet-truck-manual');
  assert.equal(current().components.vehicle.config.maxLift,.12);
  assert.equal(f.document.additions.get(id).descriptor.variant,'catalogue:equipment.vehicle.pallet-truck-manual');
  assert.equal(f.runtime.records.get(robot.id).object,robot.object);
  assert.match(await ask('Confirmar cambio'),/no hay un cambio pendiente/i);

  tablet.selectTarget(id);
  const press=label=>tablet.editPage().actions.find(a=>a.label===label).run();
  press('Modelos compatibles');
  const options=tablet.alternatives(tablet.target());
  assert.ok(options.some(m=>m.nativeVariant===originalVariant));
  for(let i=0;i<options.findIndex(m=>m.nativeVariant===originalVariant);i++)press('Modelo ›');
  press('Cambiar modelo');
  assert.equal(current().components.vehicle.config.variant,'pallet-truck-manual');
  await press('Confirmar cambio');
  assert.equal(current().components.vehicle.config.variant,originalVariant);
  assert.equal(current().object.name,vehicle.object.name);
  assert.equal(f.document.additions.get(id).descriptor.variant,'catalogue:'+options.find(m=>m.nativeVariant===originalVariant).id);
});

test('floor transport does not relax the height, payload and task requirements of other stations',()=>{
  const base=vehicles.defaults('forklift-electric-4w');
  const jack=catalog.byId.get('equipment.vehicle.pallet-truck-manual');
  const reason=overrides=>catalog.replacementReason('vehicle',{...base,...overrides},jack);
  assert.equal(reason({}),'');
  assert.match(reason({initialLift:.5}),/elevación/);
  assert.match(reason({waypointsJson:'[{"x":0,"z":0,"lift":1.4}]'}),/1.4 m/);
  assert.match(reason({mode:'automatic'}),/elevación/);
  const task={id:'one',name:'Ubicar',productId:'pallet',sourceId:'dock',destinationId:'rack',destinationSlot:1};
  assert.match(reason({trainingTasksJson:JSON.stringify([task])}),/elevación/);
  assert.match(reason({payloadKg:2100}),/capacidad/);
});

test('equipment additions use library definitions and invalid layout changes are atomic',async t=>{
  const {tablet,f}=station(t);
  const id=tablet.add(catalog.byId.get('equipment.storage.selective'),[6,3]);
  assert.ok(id);
  const before=JSON.stringify(tablet.draft);
  assert.throws(()=>tablet.stage({id,kind:'palletQueue',at:[499,499]}),/piso/);
  assert.equal(JSON.stringify(tablet.draft),before);
  await tablet.apply();
  assert.ok(f.runtime.records.get(id).components.palletQueue);
  tablet.session.select(null,'hall');
  f.runtime.start('hall');
  assert.equal(f.document.additions.has(id),false);
});

test('Jarvis reports on the plant and builds a storage layout from native equipment',t=>{
  const {tablet,f}=station(t);
  f.ctx.camera.position.set(6,1,3);
  assert.match(tablet.command('Muéstrame el estado de la planta'),/utilización/i);
  assert.match(tablet.command('¿Cuál es el estado del robot?'),/robot de paletizado/i);
  assert.match(tablet.command('Diseña un layout de almacenamiento'),/propuesta preparada/i);
  assert.deepEqual(tablet.draft.edits.map(e=>e.model),['equipment.storage.selective','equipment.vehicle.reach-truck']);
  assert.notDeepEqual(tablet.draft.edits[0].at,tablet.draft.edits[1].at);
});

test('room members share saved designs and measured production without exposing the personal library',t=>{
  const {tablet,terminal,f}=station(t);
  tablet.command('Cambia el robot por un paletizador');
  tablet.save('Diseño individual');
  const room={id:'room-1',role:'host',state:{}};
  f.ctx.studio={room};
  const host=new EquipmentTablet(terminal);
  assert.deepEqual(host.saved,[]);
  host.command('Cambia el robot por un paletizador');
  host.save('Diseño de grupo');
  host.beginMeasurement();
  f.runtime.time+=61;
  host.tick();
  assert.equal(host.results.length,1);
  assert.equal(host.results[0].seconds,61);
  const group=host.session.roomLibrary;
  assert.equal(group.roomId,room.id);
  assert.equal(group.data.revision,2);
  // A newly joined client receives only the state sent by the authority.
  delete host.session.roomLibrary;
  room.role='participant';
  const guest=new EquipmentTablet(terminal);
  assert.deepEqual(guest.saved,[]);
  room.state.equipmentLibrary=JSON.parse(JSON.stringify(group.data));
  guest.tick();
  assert.deepEqual(guest.saved.map(p=>p.name),['Diseño de grupo']);
  assert.deepEqual(guest.results,host.results);
  assert.throws(()=>guest.beginMeasurement(),/anfitrión/);
  assert.throws(()=>guest.save('Propuesta'),/anfitrión/);
  f.ctx.studio.room={id:'other-room',role:'host',state:{}};
  assert.deepEqual(new EquipmentTablet(terminal).saved,[]);
  f.ctx.studio.room=null;
  assert.equal(new EquipmentTablet(terminal).saved[0].name,'Diseño individual');
});
