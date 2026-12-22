import test from 'node:test';
import assert from 'node:assert/strict';
import {attitude,chooseTarget,field,frame,hold,pendingTargets,planSphere,project,ray,SphereMap,stationLinks} from '../../packages/scene-capture/SphereCapture.mjs';
import room from '../../packages/scene-capture/RoomCapture.cjs';
import quality from '../../packages/scene-capture/CaptureQuality.cjs';
import {depthReferences} from '../../packages/scene-capture/CaptureGuide.mjs';
import {ScanProject} from '../../apps/public-viewer/ScanProject.js';
import archive from '../../packages/scene-capture/ScanArchive.cjs';

const red={data:[230,15,0,255],width:1,height:1};
const pose=(yaw=0,pitch=0,roll=0)=>[1,yaw,pitch,roll,60,48];
const close=(a,b)=>assert(Math.abs(a-b)<.001,a+' vs '+b);

test('Rear camera, local meridian, landscape and poles keep the optical axes',()=>{
  for(const alpha of [0,20,90,305,359]){
    const e={alpha,beta:90,gamma:0};
    const f=attitude(e,room.viewDirection(e).yaw);
    f.forEach(x=>close(x,0));
    close(attitude({...e,beta:117},room.viewDirection(e).yaw)[1],27);
    close(attitude({...e,beta:172},room.viewDirection(e).yaw)[1],82);
  }
  for(const beta of [0,180]){
    const f=attitude({alpha:30,beta,gamma:0},0);
    close(f[1],beta-90);
    const camera=frame(pose(...f));
    close(camera.right[0],Math.cos(Math.PI/6));
    close(camera.right[1],.5);
  }
  // At a quarter turn the screen top is device +X.
  const f=attitude({alpha:0,beta:90,gamma:0},0,90);
  close(f[2],-90);
  assert(project(frame(pose(...f)),ray(20,0)).y<0);
  assert.equal(attitude({alpha:null,beta:0,gamma:0},0),undefined);
});

test('Projection uses the video field, wraps at the seam and gives a cue even straight behind',()=>{
  const front=frame(pose());
  close(project(front,ray(30,0)).x,1);
  close(project(front,ray(0,24)).y,-1);
  const p=project(frame(pose(179)),ray(-179,0));
  close(p.error,2);assert(p.x>0);
  const back=project(front,ray(180,0));
  close(back.error,180);assert(Math.abs(back.x)>1);
});

const door=(x=30,light=160,contrast=56)=>{
  const pixels=new Uint8Array(128*80).fill(light);
  for(let j=12;j<75;j++)pixels.fill(light-contrast,j*128+x,j*128+x+22);
  return {detail:(2*22+2*63)*contrast/pixels.length,pixels};
};

test('A sparse but sharp indoor edge can advance the sphere even with low average detail',()=>{
  const front=door(),side=door(68);
  assert(front.detail<1);
  assert(quality.sphereSample(front).ready);
  assert(quality.sphereSample(side,front.pixels).ready);
  const faint=door(10,120,8);
  for(let j=12;j<75;j++)faint.pixels.fill(112,j*128+60,j*128+82);
  const subtle=quality.sphereSample({...faint,detail:faint.detail*2});
  assert(!subtle.ready&&subtle.manual);
  assert.equal(quality.retryPhoto({edge:.32,bright:0,dark:0},null,true),'');
  assert(quality.retryPhoto({edge:.32,bright:0,dark:0}));
  for(const f of [front,door(30,185),door(5,0,0),door(5,255,0),door(5,115,0)]){
    const info=quality.sphereSample(f,front.pixels);
    assert(info.warning&&!info.ready&&!info.manual);
  }
  assert(quality.retryPhoto({edge:.05,bright:0,dark:0},null,true));
  assert(quality.retryPhoto({edge:14,bright:.55,dark:0},null,true));
});

test('The hold timer resets on motion, roll, target changes and background pauses',()=>{
  const t=planSphere(60,48)[0],a=frame(pose()),first=hold(null,a,t,0,6);
  assert.equal(hold(first,a,t,240,6).progress,1);
  assert.equal(hold(first,a,t,420,6).progress,1);
  assert.equal(hold(first,a,{...t},240,6).progress,1);
  assert.equal(hold(first,frame(pose(7)),t,250,6).reason,'align');
  for(const second of [hold(first,a,t,960,6),hold(first,frame(pose(2)),t,240,6),
    hold(first,frame(pose(0,0,3)),t,240,6),hold(first,a,{...t,axis:ray(3,0)},240,6)]){
    assert.equal(second.progress,0);
  }
});

test('Variable lens and aspect plans cover the sphere including zenith and nadir',()=>{
  assert.deepEqual(planSphere(0,55),[]);
  assert.deepEqual(planSphere(44,NaN),[]);
  assert(field(400,300,{zoom:2})[0]<field(400,300)[0]);
  assert.equal(field(400,300,{horizontal:75,focal35:55})[0],75);
  assert(field(400,300,{focal35:55})[0]<field(400,300,{focal35:24})[0]);
  const counts=new Set();
  for(const size of [[320,240],[720,1280],[1280,720],[1080,1440],[360,360],[720,1280,{horizontal:68}]]){
    const fov=field(...size),plan=planSphere(...fov),map=new SphereMap(),poses=[];
    counts.add(plan.length);
    assert(plan.some(p=>p.pitch===90)&&plan.some(p=>p.pitch===-90));
    for(const target of plan){
      const p=[1,target.yaw,target.pitch,0,...fov];
      assert(room.validSphere(p));
      poses.push(p);map.add(p,red);
    }
    assert.equal(pendingTargets(plan,poses).length,0);
    assert.equal(map.percent,100);
    assert.equal(map.gap(),undefined);
  }
  assert(counts.size>3);
});

test('Missing ceiling remains visible and can be targeted even after most pictures are saved',()=>{
  const plan=planSphere(60,48),map=new SphereMap();
  const poses=plan.filter(t=>t.pitch<90).map(t=>pose(t.yaw,t.pitch));
  for(const p of poses)map.add(p,red);
  const left=pendingTargets(plan,poses);
  assert.equal(left.length,1);
  assert.equal(chooseTarget(left,ray(0,0)).pitch,90);
  const percent=map.percent;
  assert(percent>=95&&percent<100);
  assert(map.gap().pitch>80);
  map.add(poses[0],red);assert.equal(map.percent,percent);
  map.add(pose(0,90),red);assert.equal(map.percent,100);
  assert.equal(chooseTarget([],ray(0,0)),undefined);
});

test('The surrounding preview projects only the observed rays, with no double counting at the seam',()=>{
  const map=new SphereMap(),render=yaw=>{
    const data=new Uint8ClampedArray(4);
    map.view(data,1,1,frame(pose(yaw)),1,1);
    return [...data];
  };
  assert.equal(map.percent,0);
  map.add(pose(179),red);
  assert.deepEqual(render(-179),red.data);
  assert.deepEqual(render(0),[0,0,0,0]);
  const p=map.percent;
  map.add(pose(179),red);assert.equal(map.percent,p);
  const compare=new SphereMap();compare.add(pose(0,90),red);
  assert(Math.abs(compare.percent-p)<=1);
});

test('Even a strong local fit cannot turn a single guided position into confirmed depth',()=>{
  const ids=['a','b','c'],log=ids.map(id=>({id,aim:[1,12],sphere:pose()}));
  const mesh={observed:new Uint8Array(96).fill(1),triangles:[0,1,2],measured:96,refs:[0,1,2],index:1};
  const assets=new Map([['a:b:c',mesh]]);
  for(const model of [undefined,{groups:[[mesh]]},{registration:[{}],groups:[[mesh]]}]){
    const evidence=()=>[...depthReferences(ids,assets,model,log)];
    assert.deepEqual(evidence(),[]);
    log[2].sphere[0]=2;assert.deepEqual(evidence(),['b']);
    log[2].aim[0]=2;assert.deepEqual(evidence(),[]);
    log[2].aim[0]=1;log[2].sphere[0]=1;
  }
});

test('Camera suggestions cross the seam but exclude different rooms, repeated stations and roll',()=>{
  const shot=(station,yaw,zone=1,roll=0)=>({sphere:[station,yaw,0,roll,60,48],aim:[zone,18]});
  const links=stationLinks([shot(1,179),{},shot(1,-179),shot(2,-178),shot(3,179,2),
    shot(4,178,1,90),shot(5,120),shot(2,179),shot(3,-179)]);
  assert.deepEqual(links[0],[7,8]);
  assert.deepEqual(links[1],[]);
  assert.deepEqual(links[5],[]);
  assert.deepEqual(links[6],[]);
});

test('Pose and station survive project reload and ZIP in photo order alongside legacy and invalid records',async t=>{
  const controller=new AbortController();t.after(()=>controller.abort());
  const session=new ScanProject(controller.signal);
  session.process=()=>{};await session.init();
  const add=(i,p)=>session.append(new File([String(i)],'test.jpg',{type:'image/jpeg'}),
    {small:{width:320,height:240},width:320,height:240,thumb:''},
    {...door(12+20*i),detail:10},false,null,null,[2,12],p);
  const first=pose(30,38,-7),second=[2,...pose(-60,-32).slice(1)];
  for(const [i,s] of [first,undefined,second,pose(45,98)].entries())assert(await add(i,s));
  await session.load(session.project);
  const read=async()=> (await archive.readRoutes(await session.archive(true,()=>{}),controller.signal))[0];
  const batch=await read();
  assert.deepEqual(batch.spheres,[first,null,second,null]);
  assert.deepEqual(batch.aims,[[2,1],[2,12],[2,34],[2,12]]);
  await session.remove(3);await session.remove(2);
  assert.deepEqual((await read()).spheres,[first,null]);
  for(const invalid of [[...first,0],[1,NaN,0,0,40,60],pose(-184),pose(0,0,185),[0,0,0,0,40,60],[1,0,0,0,0,60]])assert(!room.validSphere(invalid));
});
