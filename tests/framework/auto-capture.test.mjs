import assert from 'node:assert/strict';
import test from 'node:test';
import adaptive from '../../packages/scene-capture/AutoCapture.cjs';
import scanner from '../../packages/scene-capture/CameraScanner.cjs';

function frame(offset=0,scale=1,bias=0){
  const pixels=Uint8Array.from({length:128*80},(_,k)=>{
    const x=(k+offset)&127,y=k>>7;
    return (45+(11*x+3*y+((x*y)%11)*4)%137)*scale+bias;
  });
  const rgba=Uint8Array.from({length:pixels.length*4},(_,i)=>pixels[i>>2]);
  return scanner.frameScore({drawImage(){},getImageData:()=>({data:rgba})},{});
}

test('live metering ignores gain, offset and a small moving region but resumes on a new wall',()=>{
  const a=frame(),b=frame(0,1.12,14);
  b.pixels.fill(132,512,600);
  assert(adaptive.change(a.pixels,b.pixels).fraction<.01);
  assert.equal(scanner.sweepSample({...b,delta:24},a.pixels).ready,false);
  assert(scanner.sweepSample(frame(12),a.pixels).ready);
  assert.equal(adaptive.change(null,b.pixels),null);
});

test('a short focus hold is distinct from a duplicate or a changed camera view',()=>{
  const a=frame(),b=frame(),q=adaptive.inspect(a);
  b.pixels.fill(90,0,2400);
  for(let i=2400;i<b.pixels.length;i++)b.pixels[i]=a.pixels[i]*.45+60;
  b.detail=1;
  assert.equal(adaptive.sweepGate(b,a.pixels,{},false,{...q,focus:4}),'soft');
  assert.equal(adaptive.sweepGate(b,a.pixels,{},false,null),undefined);
  assert.equal(adaptive.sweepGate(a,a.pixels,{},true,q),'stable');
});

test('collapse pauses, prefer a better exposed take and keep input order and endpoints',()=>{
  const a=frame(0,.65),b=frame(),c=frame(5),d=frame(11);
  const frames=[a,b,b,b,frame(0,0),c,c,d];
  assert.deepEqual(adaptive.keyframes(frames,8),[b,c,d]);
  assert.deepEqual(adaptive.keyframes(frames,8,{prior:b.pixels}),[c,d]);
  const seq=Array.from({length:36},(_,i)=>({...frame(i),time:i}));
  const picked=adaptive.keyframes(seq,7).map(x=>x.time);
  assert.equal(picked.length,7);
  assert.equal(picked[0],0);assert.equal(picked.at(-1),35);
  assert(picked.every((x,i)=>!i||x>picked[i-1]));
});

test('prefer better focus on a close quality tie without drifting to a softer shot',()=>{
  const a=frame(),b=frame();
  for(let i=0;i<b.pixels.length;i++)b.pixels[i]+=(i&1)?4:-4;
  const q=adaptive.inspect(a),r=adaptive.inspect(b);
  assert(r.focus>q.focus*1.02);
  b.detail=Math.min(a.detail,45)*(q.score/r.score*.997)**2;
  const candidates=[a,b,a];
  const [chosen]=adaptive.keyframes(candidates,1);
  assert.equal(chosen===b,true);
});

test('streaming album selection flushes the best of a run only once, including the last view',()=>{
  const prior=frame(),a=frame(14,.65),b=frame(14),c=frame(30);
  const picker=adaptive.picker({stills:true,prior:prior.pixels});
  assert.equal(picker.offer(prior),undefined);
  assert.equal(picker.offer(a),undefined);
  assert.equal(picker.offer(b),undefined);
  assert.equal(picker.offer(frame(0,0)),undefined);
  assert.equal(picker.offer(c).frame,b);
  assert.equal(picker.finish().frame,c);
  assert.equal(picker.finish(),undefined);
});

test('only a 360 source treats a circular shift across the seam as the same station',()=>{
  const a=frame(),turn=frame(71),walk=frame(74);
  for(let i=0;i<walk.pixels.length;i+=3)walk.pixels[i]=210-walk.pixels[i];
  const views=[a,turn,walk];
  assert.deepEqual(adaptive.keyframes(views,3,{sphere:true}).map(v=>views.indexOf(v)),[0,2]);
  const step=frame();
  for(let k=0;k<step.pixels.length;k+=2)step.pixels[k]+=k%4?2:-2;
  assert.equal(adaptive.keyframes([a,step],2,{sphere:true,stills:true}).length,2);
  assert.deepEqual(adaptive.keyframes([a,turn,walk],3),[a,turn,walk]);
});

test('video planning redistributes views out of pauses, honours the trim and bounds work',async()=>{
  const times=[],progress=[],still=frame(),video={videoWidth:1024,videoHeight:512};
  const options={from:2,to:12,limit:8,signal:new AbortController().signal,
    seek:(_,t)=>times.push(t),read:()=>times.at(-1)<9?still:frame(times.length),
    progress:(i,n)=>progress.push([i,n])};
  const selected=await adaptive.videoPlan(null,video,options);
  assert.equal(times.length,32);
  assert.deepEqual(progress.at(-1),[32,32]);
  assert(times.every(t=>t>2&&t<12));
  assert.equal(selected.filter(x=>x.time<9).length,1);
  assert.equal(selected.length,8);
  await assert.rejects(adaptive.videoPlan(null,video,{...options,limit:641}),/límite/);
  await assert.rejects(adaptive.videoPlan(null,video,{...options,to:1}),/duración/);
});

test('cancel after seek without decoding or mixing resolutions',async()=>{
  const video={videoWidth:1024,videoHeight:512},ac=new AbortController();
  const options={from:0,to:4,limit:8,signal:ac.signal,read:()=>assert.fail('unexpected decode')};
  await assert.rejects(adaptive.videoPlan(null,video,{...options,seek:()=>{video.videoHeight=720;}}),/formato/);
  await assert.rejects(adaptive.videoPlan(null,video,{...options,seek:()=>ac.abort()}),{name:'AbortError'});
});
