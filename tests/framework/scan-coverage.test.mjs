import {test} from 'node:test';
import assert from 'node:assert/strict';
import {coverageScan,coverageSummary,directions} from '../../packages/scene-capture/ScanCoverage.mjs';
import {blendPose} from '../../packages/scene-capture/SceneWalk.mjs';
import {identity} from '../../packages/scene-capture/ScanStructure.mjs';
import {checkRevisit,referencePlan} from '../../packages/scene-capture/SweepAlignment.mjs';

const transform={basis:identity(),offset:[0,0,0],scale:1};
const station=(index,x=0,yaw=0)=>({index,width:360,height:640,focal:420,
  transform:{...transform,offset:[x,0,0],basis:[[Math.cos(yaw),0,-Math.sin(yaw)],[0,1,0],[Math.sin(yaw),0,Math.cos(yaw)]]}});
function wall(axis,d,measured=1,lo=-1,hi=1){
  const positions=[];
  for(const [u,v] of [[lo,-1],[hi,-1],[hi,1],[lo,1]]){
    const p=[];p[axis]=d;p[(axis+1)%3]=u;p[(axis+2)%3]=v;
    positions.push(...p);
  }
  return {positions:new Float32Array(positions),triangles:new Uint16Array(d<0?[0,1,2,0,2,3]:[0,2,1,0,3,2]),
    observed:new Uint8Array(4).fill(measured)};
}
const walls=[wall(0,-1),wall(0,1),wall(1,-1),wall(1,1),wall(2,-1)];
const closed=[...walls,wall(2,1)];
const stops=[station(0),station(1,.17),station(2,0,Math.PI),station(6,0)];
test('a limited camera budget preserves a viable rear pass against higher-scoring frontal duplicates',()=>{
  const poses=new Map(),labels=new Map(),common=new Map(),indices=[];
  for(let block=0;block<4;block++)for(let j=0;j<3;j++){
    const id=3*block+j;
    indices.push(id);
    const R=block===3?[[-1,0,0],[0,1,0],[0,0,-1]]:identity();
    poses.set(id,{R,t:[.08*(j-1),0,0]});
    const n=block===3?15:100;
    labels.set(id,new Map(Array.from({length:n},(_,k)=>[100*block+k,{z:1}])));
    common.set(id,new Map([0,1,2].filter(i=>i!==j).map(i=>[3*block+i,n])));
  }
  const plan=referencePlan({indices,poses,labels,common,f:200},indices.map(i=>i<9?100:1),2);
  assert.equal(plan.length,2);
  assert.ok(plan.some(row=>row.index>=9));
  assert.ok(plan.some(row=>row.index<9));
});
test('360° samples 24 bearings, both slopes and poles, closes the seam and skips route cuts',()=>{
  const scan=coverageScan(closed,stops);
  assert.deepEqual(scan.settings.positions,[0,.5,1,1.5,2,3]);
  assert.deepEqual(scan.settings.breaks,[3]);
  assert.throws(()=>scan.sample(2.5),/tramos/);
  const list=scan.settings.positions.map(t=>scan.sample(t,true));
  for(const row of list){
    assert.equal(row.counts.length,74);
    assert(row.map.every(n=>n===1));
    for(const c of row.counts)assert.deepEqual(c,{seen:scan.settings.pixels,estimated:0,missing:0,occluded:0});
  }
  assert.deepEqual(list[0].map,list.at(-1).map);
  assert.equal(coverageSummary(list)[0].missing.mean,0);
  assert.equal(coverageSummary([])[0].missing,null);
});
test('a missing rear wall remains open with repeated shots, photographic relief and a facade viewed from behind',()=>{
  const rear=wall(2,1);
  const scan=coverageScan([...walls,...walls,{...rear,visualOnly:true}],stops);
  const {pixels}=scan.settings;
  const front=scan.sample(0),turn=scan.sample(2);
  assert.equal(front.counts[0].seen,pixels);
  assert.equal(front.counts[12].missing,pixels);
  assert.equal(turn.counts[0].missing,pixels);
  assert.equal(turn.counts[12].seen,pixels);
  assert.equal(coverageSummary([front,turn])[0].worst,2);
  const reverse=coverageScan([wall(2,-1)],[{...station(0,0,Math.PI),transform:{...station(0,0,Math.PI).transform,offset:[0,0,-2]}}]);
  assert.equal(reverse.sample(0).counts[0].missing,pixels);
  assert.throws(()=>coverageScan([{...rear,visualOnly:true}],stops),/malla/);
  const repair=coverageScan([...walls,rear],stops).sample(0);
  assert.equal(repair.counts[12].seen,pixels);
  assert.deepEqual(front.counts[0],repair.counts[0]);
});
test('only the nearest layer wins even when estimated, and duplicate geometry never raises coverage',()=>{
  const front=wall(2,-.45,0,-.15,.15),back=wall(2,-1);
  const scan=coverageScan([front,back],[station(0)]);
  const result=scan.sample(0).counts;
  const c=result[0];
  assert(c.seen>0&&c.estimated>0);
  assert.equal(c.estimated,c.occluded);
  assert.equal(c.missing,0);
  assert.deepEqual(coverageScan([back,front,front,back],[station(0)]).sample(0).counts,result);
  assert(result.every(c=>c.seen+c.estimated+c.missing===scan.settings.pixels));
  const mixed=wall(2,-1);mixed.observed[0]=0;
  assert.equal(coverageScan([mixed],[station(0)]).sample(0).counts[0].seen,0);
  assert.equal(coverageScan([wall(2,-1,1)], [station(0)]).sample(0).counts[0].seen,scan.settings.pixels);
});
test('direction, pose and visibility agree with the viewer when crossing to an adjacent room through a doorway',()=>{
  const door=[wall(2,-1,1,-1,-.16),wall(2,-1,1,.16,1)];
  const cameras=[station(0),station(1,.4),station(2)];
  cameras[1].transform.offset[2]=-.45;
  const scan=coverageScan(door,cameras),rows=scan.settings.positions.map(t=>scan.sample(t));
  assert(rows[0].counts[0].missing>0);
  assert(rows[1].pose.offset[0]>0&&rows[1].pose.offset[0]<.4);
  assert.equal(rows[2].counts[0].missing,0);
  assert.deepEqual(rows[0].counts,rows.at(-1).counts);
  const farWall=wall(2,-2);
  const partial=coverageScan([...door,farWall],cameras).sample(0);
  // At twice the distance a wall of equal height cannot cover rays above
  // or below it. Doubling its height closes exactly those two openings.
  assert(partial.counts[0].missing>0&&partial.counts[0].missing<rows[0].counts[0].missing);
  for(let i=1;i<farWall.positions.length;i+=3)farWall.positions[i]*=2;
  assert.equal(coverageScan([...door,farWall],cameras).sample(0).counts[0].missing,0);
  const right=coverageScan([wall(0,1)],[station(0)]).sample(0);
  for(const [i,{yaw,pitch}] of directions.entries()){
    const {view}=blendPose(transform,transform,0,yaw*Math.PI/180,-pitch*Math.PI/180);
    if(-view[2]>.99)assert.equal(right.counts[i].seen,scan.settings.pixels);
    if(-view[2]<-.1)assert.equal(right.counts[i].seen,0);
  }
});

test('reserved landmarks distinguish a true return, a translated matching doorway, rotation alone and disconnected routes',()=>{
  const w=320,h=240,f=180,poses=new Map();
  for(const [i,x] of [[0,0],[1,.05],[2,.1],[10,0]])poses.set(i,{R:identity(),t:[-x,0,0]});
  const group={poses,indices:[...poses.keys()],f};
  const tracks=[],checks=[];
  for(let id=0;id<20;id++){
    const x=(id%5-2)*.26,y=(Math.floor(id/5)-1.5)*.28,z=1+.12*(id%3);
    const ray=i=>({id,i,x:w/2+f*(x+poses.get(i).t[0])/z,y:h/2+f*y/z});
    tracks.push({id,obs:[0,1,2].map(ray)});
    checks.push(ray(10));
  }
  const pair={i:0,j:10,checks};
  const ok=checkRevisit(pair,tracks,[group],w,h);
  assert.equal(ok.reason,null);
  assert.equal(ok.valid,20);
  assert.equal(ok.relativeGap,0);
  assert.equal(ok.angle,0);
  assert.equal(checkRevisit({...pair,checks:checks.map(c=>({...c,x:c.x+18}))},tracks,[group],w,h).reason,'reprojection');
  assert.equal(checkRevisit(pair,tracks,[{...group,indices:[0,1,2]}],w,h).reason,'separate');
  const still=tracks.map(t=>({...t,obs:t.obs.map(p=>({...t.obs[0],i:p.i}))}));
  assert.equal(checkRevisit(pair,still,[group],w,h).reason,'reprojection');
});
