import test from 'node:test';
import assert from 'node:assert/strict';
import fixture from '../support/public-demo-fixture.cjs';
import {defaultPlan, bestResult, comparableResults, incoming} from '../../projects/smarttwin/DemoMissions.js';
import Terminal from '../../projects/smarttwin/DemoWarehouseTerminal.js';
import DemoMissionTablet,{missionPage} from '../../projects/smarttwin/DemoMissionTablet.js';
import {drawDemoStationPlan} from '../../projects/smarttwin/DemoStationPlan.js';
import {buildGuidanceTargets} from '../../modules/logistica-industrial/functions/montacargas/runtime/VehicleGuidancePlanner.js';

test('receiving reserves two real cells and requires distinct pallet scans and forklift deliveries',()=>{
  const f=fixture({manual:true});
  try{
    const op=f.operations,m=op.missions,s=f.runtime,{rack,vehicle}=op.refs(),v=vehicle.components.vehicle,api=s.vehicleRuntime;
    const lower=m.receiptPreview([1,6]), middle=m.receiptPreview([2,8]);
    assert(lower.distance>0 && middle.distance>0);assert(middle.height>lower.height);
    assert.throws(()=>m.start({...defaultPlan(),layout:'custom',slots:[1,0]}),/libres/);
    assert.equal(m.cells().filter(c=>c.status==='reserved').length,0);
    m.savePlan(defaultPlan());m.start(defaultPlan());
    assert.equal(m.cells().filter(c=>c.status==='reserved').length,2);
    const attempt=m.active.id;
    const t=Object.assign(Object.create(Terminal.prototype),{
      runtime:s, operations:op, codes:new Map(), loadIndex:new Map(op.loads().map(r=>[r.id,r])), missionTablet:{authority:true}
    });
    function moveTo(dock){
      assert(dock);
      vehicle.object.position.copy(dock.position);
      vehicle.object.quaternion.setFromAxisAngle(new f.THREE.Vector3(0,1,0),dock.yaw);
      f.scene.updateMatrixWorld(true);
      assert(api.applyPose(vehicle,{...v.pose,lift:dock.toolY-v.originWorld.y-v.config.forkBaseHeight,tilt:0},false));
      f.scene.updateMatrixWorld(true);
    }
    for(const [i,code] of incoming.entries()){
      const entry=[...s.sourceRuntime.entries].find(e=>e.spec.id===code),p=entry.product,reading=t.describe(p);
      assert.equal(reading.units,4);
      m.registerScan({...reading,demoAttempt:'stale'});
      m.registerScan({...reading,demoAttempt:attempt,units:1});
      assert.equal(m.active.scanned.length,i);
      t.tagScan(reading);t.tagScan(reading);assert.equal(reading.demoAttempt,attempt);
      assert.equal(m.active.scanned.length,i+1);assert(op.inspections.has(entry.id));
      m.observe();assert.equal(m.quantity(),i);
      const source=buildGuidanceTargets({simulation:s,ctx:f.ctx},vehicle).find(t=>t.product===p);
      assert(source?.dock,source?.reason);moveTo(source.dock);assert(api.pickup(vehicle,p),v.warning);
      const destination=api.missionDestination(vehicle,{targetId:rack.id,action:'drop'});
      assert(destination);moveTo(api.dropDock(vehicle,{},destination));
      api.carry(vehicle,false);f.scene.updateMatrixWorld(true);assert(api.release(vehicle,destination),v.warning);
      m.observe();
    }
    assert.equal(m.active,null);assert.equal(m.results.length,1);
    const result=m.results[0];assert.equal(result.outcome,'passed');assert.equal(result.quantity,2);
    assert.equal(m.cells().filter(c=>c.status==='reserved').length,0);
    const ledger=op.exportLedger();op.applyLedger(JSON.parse(JSON.stringify(ledger)));
    assert.deepEqual(m.results[0],result);assert.deepEqual(m.plans,[defaultPlan()]);
  }finally{f.close();}
});

test('interruption releases only the mission reservations and comparisons respect the goal and SKU',()=>{
  const f=fixture({manual:true});
  try{
    const m=f.operations.missions;
    for(const layout of ['lower','middle','together']){
      m.start({...defaultPlan(),layout});const result=m.finish(true);
      assert.equal(result.outcome,'stopped');assert.equal(m.cells().filter(c=>c.status==='reserved').length,0);
    }
    const base=m.results[0], timed={...base,plan:{...base.plan,goal:'time'}};
    assert.equal(comparableResults([...m.results,timed],base).length,3);assert.equal(bestResult(m.results,base),undefined);
    const first={...base,id:'a',outcome:'passed',elapsed:45},second={...base,id:'b',outcome:'passed',elapsed:30};
    assert.equal(bestResult([...m.results,first,second],base),second);
    const dispatch={...base,plan:{...base.plan,route:'dispatch',sku:'demo-crate'}};
    assert.deepEqual(comparableResults([base,dispatch,{...dispatch,plan:{...dispatch.plan,sku:'other'}}],dispatch),[dispatch]);
  }finally{f.close();}
});

test('the XR tablet can prepare a custom rack plan, run it and confirm a new shift from its touch surface',()=>{
  const f=fixture({manual:true});
  try{
    let restarts=0;
    const canvas={
      measureText:text=>({width:String(text).length*6}),fillRect(){},fillText(){},strokeRect(){},save(){},restore(){},
      translate(){},scale(){},beginPath(){},rect(){},clip(){},stroke(){},lineTo(){},moveTo(){},setLineDash(){}
    };
    const terminal={
      ctx:{vrMode:true,camera:new f.THREE.PerspectiveCamera()},dom:{},runtime:f.runtime,operations:f.operations,opened:true,page:0,pages:[],
      controller:{options:{onRestartTurn:()=>{restarts++;}}},canOperate:()=>true,
      screenSurface:{ctx:canvas,texture:{}}
    };
    const view=new DemoMissionTablet(terminal,'qa-xr');
    terminal.refresh=()=>{
      terminal.pages=view.pages();terminal.lastSignature=JSON.stringify(terminal.pages);view.render();
    };
    terminal.refresh();
    const press=action=>{
      const box=typeof action==='string'?view.xrActions.find(b=>b.action.key===action):action;
      assert(box,'Missing XR action '+action);
      assert(view.press({x:(box.x+20)/900,y:1-(box.y+25)/580}));
    };
    assert.equal(view.reading,missionPage);
    for(const [route,expected] of [['receiving',/REC-01.*A01\/R01.*Tu posición/],['packing',/Mesa.*Pallet.*A01\/R01/],['dispatch',/Banda.*Robot.*recogida de pallets.*DES-01/]]){
      assert.match(drawDemoStationPlan(canvas,terminal,route),expected);
    }
    press('map');assert.equal(view.reading,'Plano de la misión');press('missions');
    press('goal');assert.equal(view.plan.goal,'time');
    press('plan');press('layout');press('layout');press('layout');
    assert.equal(view.plan.layout,'custom');
    for(const which of [0,1]){
      const cell=view.xrActions.find(b=>b.action.which===which);
      assert(cell);press(cell);
      assert.equal(view.plan.slots[which],Number(cell.action.key.slice(5)));
    }
    assert.equal(new Set(view.plan.slots).size,2);
    press('save');press('start');
    assert.deepEqual(view.missions.active.plan,view.plan);
    press('stop');press('continue');assert(view.missions.active);
    press('stop');press('finish');assert.equal(view.selectedResult().outcome,'stopped');
    press('new-turn');press('keep-turn');assert.equal(restarts,0);
    press('new-turn');press('restart');assert.equal(restarts,1);
    terminal.ctx.studio={room:{role:'observer'}};view.open();
    assert.deepEqual(view.actions().map(a=>a.key),['report','map']);
  }finally{f.close();}
});
