import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),h=require('../legacy/test-vehicle-runtime.js'),T=h.THREE;
const near=(a,b,epsilon=1e-5)=>assert(Math.abs(a-b)<epsilon,`${a} != ${b}`);

test('public forklift blades centre in the real pallet openings, tolerate ordinary misalignment and lift the original stock',()=>{
 const f=require('../support/public-demo-fixture.cjs')({manual:true}),s=f.runtime,a=s.vehicleRuntime,r=[...s.records.values()].find(r=>r.components.vehicle),v=r.components.vehicle,p=[...s.products.values()].find(p=>p.item?.palletOwnerId&&!p.packing);
 try{
  near(v.config.forkSpread,.48);near(v.config.liftSpeed,.5);assert(v.config.speed<=.95&&v.config.reverseSpeed<=.6&&v.config.acceleration<=.35&&v.config.accelerationJerk<=.25);
  const rig=a.rig(r),blades=rig.forks.children.find(n=>n.isMesh&&n.name.startsWith('Conjunto')&&n.userData.vehicleForkBlade),positions=blades.geometry.attributes.position,extents=[{min:Infinity,max:-Infinity},{min:Infinity,max:-Infinity}];
  for(let i=0;i<positions.count;i++){const x=positions.getX(i),side=extents[x<0?0:1];side.min=Math.min(side.min,x);side.max=Math.max(side.max,x);}
  near((extents[1].min+extents[1].max-extents[0].min-extents[0].max)/2,.48);extents.forEach(side=>near(side.max-side.min,v.config.forkWidth));
  const dock=a.pickupDock(r,{yaw:Math.PI},p),place=(lateral=0,angle=0)=>{r.object.position.copy(dock.position).add(new T.Vector3(lateral,0,0));r.object.quaternion.setFromAxisAngle(new T.Vector3(0,1,0),dock.yaw+angle);f.scene.updateMatrixWorld(true);a.applyPose(r,{...v.pose,lift:dock.toolY-v.originWorld.y-v.config.forkBaseHeight,tilt:0},false);f.scene.updateMatrixWorld(true);};
  place();const clearance=[-1,1].map(side=>a.pocketClearance(r,p,side));assert(clearance.every(c=>c&&c.lateralM>.094));assert.notEqual(clearance[0].index,clearance[1].index);
  for(const lateral of [-.03,0,.03])for(const angle of [-.026,0,.026]){place(lateral,angle);assert([-1,1].every(side=>a.pocketClearance(r,p,side)),`Real entries must allow x=${lateral}, yaw=${angle}`);}
  place(.15);assert([-1,1].some(side=>!a.pocketClearance(r,p,side)),'A support block still stops a misplaced tine.');
  place();v.driving=true;const object=p.object,mass=s.productMetadata(p).mass,owner=s.records.get(p.item.palletOwnerId),count=owner.components.palletQueue.queue.length;
  for(let i=0;i<42;i++){a.setInput(r,{lift:1});f.scene.updateMatrixWorld(true);s.execute(1/60);}
  assert(v.entry&&v.entry.product===p,v.warning);assert.equal(p.object,object);near(s.productMetadata(p).mass,mass);assert.equal(owner.components.palletQueue.queue.length,count-1);assert(!v.blocked);
 }finally{f.close();}
});

test('forward/reverse launches have matching gentle take-up and ease into cruise without acceleration snaps',()=>{
 const traces=[];
 for(const hz of [30,60,72,90,120])for(const direction of [1,-1]){
  const f=h.fixture('forklift-electric-4w',false,false);Object.assign(f.v.config,{speed:.95,reverseSpeed:.6,acceleration:.35,accelerationJerk:.25});f.v.speed=f.v.config.speed;
  const advance=(seconds,input,launch=false)=>{for(let i=0;i<Math.round(seconds*hz);i++){const before=f.v.actualSpeed,acceleration=f.v.longitudinalAcceleration;f.api.setInput(f.record,input);f.scene.updateMatrixWorld(true);f.runtime.time+=1/hz;f.api.step(1/hz);assert(Math.abs(f.v.actualSpeed-before)<=f.v.config.brakeDeceleration/hz+1e-7);if(launch){assert((f.v.actualSpeed-before)*direction>=-1e-8);assert(Math.abs(f.v.longitudinalAcceleration)<=.35001);assert(Math.abs(f.v.longitudinalAcceleration-acceleration)*hz<=.25001,'Take-up and cruise entry both retain the configured jerk limit.');}}};
  try{
   advance(1,{throttle:direction},true);const firstSecond={speed:f.v.actualSpeed,distance:f.v.distance};
   assert(Math.abs(firstSecond.speed)>.07&&Math.abs(firstSecond.speed)<.105,'A full digital key cannot create a rapid initial launch.');assert(firstSecond.distance<.045);
   advance(7,{throttle:direction},true);const limit=direction>0?.95:.6;assert(Math.abs(f.v.actualSpeed)>limit*.99&&Math.abs(f.v.actualSpeed)<=limit);assert(Math.abs(f.v.longitudinalAcceleration)<.002,'Cruise settles progressively, without cutting a large residual acceleration.');traces.push({hz,direction,...firstSecond,z:f.object.position.z});
   advance(1.5,{brake:1});near(f.v.actualSpeed,0);
  }finally{f.runtime.stop();}
 }
 for(const direction of [1,-1]){const reference=traces.find(t=>t.hz===60&&t.direction===direction);traces.filter(t=>t.direction===direction).forEach(t=>{near(t.speed,reference.speed,.004);near(t.z,reference.z,.025);});}
 for(const hz of [30,60,72,90,120]){const pair=traces.filter(t=>t.hz===hz);near(pair[0].speed,-pair[1].speed,1e-7);near(pair[0].distance,pair[1].distance,1e-7);}
 console.log('Measured first-second launches:',JSON.stringify(traces.map(({hz,direction,speed,distance})=>({hz,direction,speed,distance}))));
});

test('repeated short forward/reverse presses cannot retain propulsion or turn into a full-speed launch',()=>{
 const f=h.fixture('forklift-electric-4w',false,false);Object.assign(f.v.config,{speed:.95,reverseSpeed:.6,acceleration:.35,accelerationJerk:.25});f.v.speed=.95;
 const tick=input=>{f.api.setInput(f.record,input);f.scene.updateMatrixWorld(true);f.api.step(1/60);};
 try{for(let press=0;press<12;press++){const direction=press%2?-1:1;for(let i=0;i<18;i++){tick({throttle:direction});assert(Math.abs(f.v.actualSpeed)<.02);}for(let i=0;i<36;i++)tick({});near(f.v.actualSpeed,0);near(f.v.longitudinalAcceleration,0);}assert(f.v.distance<.08);}finally{f.runtime.stop();}
});
