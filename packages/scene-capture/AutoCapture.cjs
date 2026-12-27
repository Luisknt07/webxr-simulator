'use strict';

// Work only with the 128 x 80 metering frame. These scores describe
// image change, never a 3D pose, metric distance or confirmed coverage.
const {workstationLimit}=require('./RoomCapture.cjs');
const clamp=(v,a,b)=>Math.min(b,Math.max(a,v));

// Remove a global exposure offset AND gain. Keep the fraction of changed
// pixels as well as a clipped residual, so a tiny moving object cannot
// trigger the shutter as easily as a change across the field of view.
function change(a,b){
  if(!a||!b||a.length!==b.length||!a.length)return null;
  let sumA=0,sumB=0,sumAA=0,sumAB=0,n=0;
  for(let k=0;k<a.length;k+=7){
    sumA+=a[k];sumB+=b[k];sumAA+=a[k]*a[k];sumAB+=a[k]*b[k];n++;
  }
  const variance=sumAA-sumA*sumA/n;
  const gain=variance>n?clamp((sumAB-sumA*sumB/n)/variance,.45,2.2):1;
  const shift=(sumB-gain*sumA)/n;
  let count=0,error=0;
  for(let k=0;k<a.length;k+=7){
    const d=Math.abs(b[k]-gain*a[k]-shift);
    if(d>10)count++;
    error+=Math.min(d,36);
  }
  return {fraction:count/n,error:error/n};
}

function inspect({pixels:p,detail}){
  let sum=0,clipped=0,edge=0,broad=0;
  for(let k=0;k<p.length;k++){
    const v=p[k];
    sum+=v;if(v<6||v>249)clipped++;
    if(k<256||k>=p.length-256||k%128<2||k%128>125)continue;
    edge+=Math.abs(4*v-p[k-1]-p[k+1]-p[k-128]-p[k+128]);
    broad+=Math.abs(p[k+2]-p[k-2])+Math.abs(p[k+256]-p[k-256]);
  }
  const focus=edge/Math.max(broad,1),light=sum/p.length;
  const exposure=clamp(Math.min(light,255-light)/50,.3,1)*(1-clipped/p.length);
  const score=exposure*Math.sqrt(Math.min(45,detail))*Math.min(1.5,.35+focus);
  return {focus,light,clipped:clipped/p.length,score};
}

// A stitched 360 movie can pan past the equirectangular seam while its
// optical centre stays put. Reject a circular copy only if most latitudes
// agree. Parallax in other parts of the panorama must survive.
function yawOnly(a,b){
  let best=Infinity,offset=0;
  for(let d=0;d<128;d++){
    let error=0;
    for(let y=10;y<70;y+=6)for(let x=0;x<128;x+=5){
      const k=y*128;
      error+=Math.min(36,Math.abs(a[k+x]-b[k+((x+d)%128)]));
    }
    if(error<best){offset=d;best=error;}
  }
  if(!offset)return false;
  const aligned=new Uint8Array(a.length);
  for(let i=0;i<aligned.length;i++)aligned[i]=b[(i&~127)+((i+offset)&127)];
  const d=change(a,aligned);
  return d.fraction<.02&&d.error<1.5;
}

function acceptable(q){
  return q.light>=26&&q.light<=240&&q.clipped<=.55&&q.score>=.8;
}

// Reject a transient smear relative to the previous clear view, never
// repeatedly demand the same framing when turning into a different room.
function sweepGate(sample,prior,motion,priority,priorQuality){
  if(!prior)return;
  const delta=change(prior,sample.pixels);
  const minimum=motion.overlap===1 ? .13 : priority ? .025 : .045;
  if(delta.fraction<minimum)return 'stable';
  if(!priority&&motion.overlap>.98&&delta.fraction<.22)return 'stable';
  if(priorQuality&&delta.fraction<.55){
    const q=inspect(sample);
    if(q.focus<priorQuality.focus*.56&&q.score<priorQuality.score*.57)return 'soft';
  }
}

// Keep the sharpest representative of each run of near duplicates.
// The fixed anchor prevents a series of tiny steps from erasing a slow walk.
function picker({sphere=false,prior,stills=false}={}){
  let anchor=prior,group;
  function finish(){
    const selected=group;
    anchor=group=undefined;
    return selected;
  }
  function offer(frame){
    const q=inspect(frame);
    if(!acceptable(q)||frame.detail<1)return;
    const delta=change(anchor,frame.pixels);
    // Intentional 360 stations can be centimetres apart. Preserve small
    // residuals on stills. A moving video contains many more near copies.
    const same=delta&&(sphere?
      (stills?delta.error<.3:delta.fraction<.025&&delta.error<1.8)||yawOnly(anchor,frame.pixels):
      delta.fraction<.14&&delta.error<5.5);
    if(same){
      // In a close exposure tie prefer more sharply defined edges.
      // Compare to the peak so successive ties cannot drift to a soft frame.
      if(group){
        if(q.score>group.score*1.03||q.score>=group.peak*.99&&q.focus>group.focus*1.02)
          Object.assign(group,{frame,score:q.score,focus:q.focus});
        group.peak=Math.max(group.peak,q.score);
      }
      return;
    }
    const selected=group;
    anchor=frame.pixels;
    group={frame,score:q.score,focus:q.focus,peak:q.score};
    return selected;
  }
  return {offer,finish};
}

function keyframes(candidates,limit,options){
  if(!Number.isInteger(limit)||limit<1)return [];
  const groups=[],selection=picker(options);
  for(const frame of candidates){
    const chosen=selection.offer(frame);
    if(chosen)groups.push(chosen);
  }
  const final=selection.finish();
  if(final)groups.push(final);
  if(groups.length<=limit)return groups.map(g=>g.frame);
  if(limit===1)return [groups.reduce((a,b)=>a.score>=b.score?a:b).frame];

  // Keep endpoints. Distribute the remaining slots by visual distance,
  // not elapsed time. The time spent paused already collapsed to one group.
  let distance=0;
  groups[0].at=0;
  for(let i=1;i<groups.length;i++){
    const delta=change(groups[i-1].frame.pixels,groups[i].frame.pixels);
    distance+=clamp(delta.error,3,18);
    groups[i].at=distance;
  }
  const step=distance/(limit-1),result=[groups[0].frame];
  let last=0;
  for(let i=1;i<limit-1;i++){
    let best=last+1,score=-Infinity;
    for(let j=best;j<=groups.length-(limit-i);j++){
      const g=groups[j],gap=Math.abs(g.at/step-i);
      if(g.at>step*(i+.65)&&j>last+1)break;
      const value=Math.log(g.score+1)-1.8*gap;
      if(value>score){score=value;best=j;}
    }
    result.push(groups[best].frame);last=best;
  }
  result.push(groups.at(-1).frame);
  return result;
}

// A bounded, cancellable first pass. Decode the selected instants at
// original resolution only when the caller is ready to encode each one.
async function videoPlan(ctx,video,{from,to,limit,sphere,prior,seek,signal,read,progress}){
  signal.throwIfAborted();
  const duration=to-from;
  if(!(Number.isFinite(duration)&&duration>0&&from>=0&&Number.isInteger(limit)&&limit>0&&limit<=workstationLimit))
    throw Error('Revisa la duración y el límite de vistas.');
  const count=Math.min(2*workstationLimit,Math.max(limit,Math.min(Math.ceil(duration*6),limit*4)));
  const candidates=[],width=video.videoWidth,height=video.videoHeight;
  for(let i=0;i<count;i++){
    signal.throwIfAborted();
    const time=from+duration*(i+.5)/count;
    await seek(video,time,signal);
    signal.throwIfAborted();
    if(video.videoWidth!==width||video.videoHeight!==height)throw Error('Cambió el formato del vídeo. Divide el clip en ese punto.');
    const {pixels,detail}=read(ctx,video);
    candidates.push({pixels,detail,time});
    progress?.(i+1,count);
  }
  signal.throwIfAborted();
  return keyframes(candidates,limit,{sphere,prior});
}

module.exports={change,inspect,sweepGate,picker,keyframes,videoPlan};
