import test from 'node:test';
import assert from 'node:assert/strict';
import planTools from '../../packages/scene-capture/CapturePlan.cjs';
import ui from '../../packages/scene-capture/CapturePlanner.cjs';
import scanner from '../../packages/scene-capture/CameraScanner.cjs';

const {plan,reviewTrack,weakViews}=planTools;
const example={mode:'aerial',distance:40,fov:74,px:4000,py:3000,width:100,length:150,front:80,side:70,speed:4,shutter:800};

test('nadir grid respects both overlaps, reverses at each row, and chooses the lower count',()=>{
  const p=plan(example);
  assert.equal(p.total,126);
  assert.equal(p.points.length,p.per*p.rows);
  assert(p.step<=p.lens.height*.2&&p.gap<=p.lens.width*.30);
  assert.equal(p.points[p.per-1].y,p.points[p.per].y);
  assert(Math.abs(p.interval*example.speed-p.step)<1e-6);
  assert(Math.abs(p.lens.pixel*800*p.blur-4)<1e-6);
  const r=plan({...example,width:150,length:100});
  assert(r.turned&&r.total===p.total);
  const s=plan({...example,speed:0});
  assert.equal(s.interval,null);
  assert.equal(s.blur,0);
  assert.equal(plan({...example,length:30000}).points.length,0);
  for(const invalid of [{width:NaN},{fov:180},{front:100},{side:2},{px:0},{shutter:Infinity},{mode:'bad'}])
    assert.throws(()=>plan({...example,...invalid}));
});

test('wall and orbit estimates track the active image axes and surface distance',()=>{
  const wall=plan({...example,mode:'wall',width:7,length:3,distance:2});
  assert(wall.gap<=wall.lens.height*.30&&wall.step<=wall.lens.width*.20);
  const orbit=plan({...example,mode:'object',distance:.9,width:.5,length:.7});
  assert(orbit.turn<=10&&orbit.rows>=2);
  for(const p of orbit.points)assert(Math.abs(Math.hypot(p.x,p.y)-1.15)<1e-6);
  assert(orbit.points[orbit.per].z>orbit.points[0].z);
});

test('GPS audit skips broken positions, ignores altitude, locates a gap and never serializes coordinates',async()=>{
  const fixes=[0,0,2,4,105,110].map((x,i)=>({id:i+1,latitude:.1,longitude:x/111195,altitude:i*88}));
  fixes.push({id:7,longitude:NaN,latitude:4});
  const t=reviewTrack(fixes,{width:10,height:8});
  assert.equal(t.sites,5);assert.equal(t.missing,1);
  assert.deepEqual(t.jumps,[[4,5]]);
  assert(t.insufficient>0&&t.priority.length>0);
  assert(!/latitude|longitude|altitude/.test(JSON.stringify(t)));
  assert.throws(()=>reviewTrack(fixes.slice(0,3),{width:5,height:5}));
  const sides=[179.9999,-179.9999,-179.99984].map((longitude,i)=>({longitude,latitude:5,id:i+1}));
  assert(reviewTrack(sides,{width:50,height:30}).width<40);
  const c=new AbortController();c.abort();
  await assert.rejects(ui.readPositions(Array(5).fill(new Blob()),()=>{},c.signal),{name:'AbortError'});
});

test('the automatic shutter waits for weak steps and the review prioritizes poorly distributed ties',()=>{
  const delay=overlap=>scanner.captureDelay({ready:true,overlap,count:15});
  assert(delay(.84)<delay(.90)&&delay(.90)<delay(.97));
  assert.equal(scanner.captureDelay({ready:false,overlap:.83}),Infinity);
  const views=[{index:2,features:90,evidence:Array(24).fill(3)},{index:1,features:100,evidence:[100,...Array(23).fill(0)]},{index:4,features:40}];
  assert.deepEqual(weakViews(views).map(v=>v.index),[1,2]);
});