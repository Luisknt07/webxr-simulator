'use strict';
// CPU integration test. Render two synthetic sites at known dimensions. Survey coordinates and camera poses are known before alignment.
// Only pixels go to the solver. The marks come from the original rig, never
// from the 3D points or poses returned by the solver.
const fs=require('node:fs');
const path=require('node:path');
const os=require('node:os');
const {deflateSync,crc32}=require('node:zlib');
const {setTimeout:wait}=require('node:timers/promises');
const assert=require('node:assert/strict');
const evidence=require('../../packages/project-model/shared/survey-evidence.cjs');
const {createPhotoJobs}=require('../../apps/api/server/photo-jobs.js');

const width=960,height=720,f=1.2*width;
const rig=Array.from({length:9},(_,i)=>{
  const x=(i-4)*.4,y=.62*Math.sin(i*1.23),z=.35*Math.cos(i*1.57);
  const yaw=-Math.atan2(x,6.7-z),pitch=-Math.atan2(y,6.7-z);
  return {x,y,z,a:Math.cos(yaw),b:Math.sin(yaw),c:Math.cos(pitch),d:Math.sin(pitch)};
});
const yardTargets=[],yardLines=Array.from({length:23},(_,i)=>{
  const j=i%3,z=[5.5,8,6.5][j],x=[-1.24,0,1.24][j],y=Math.floor(i/3)*.25-.89;
  const a='A'+i,b='B'+i,dx=.35+.04*(i%5),dy=.12;
  const start={id:a,x:x-dx/2,y,z},end={id:b,x:x+dx/2,y:y+dy,z};
  if(i%2===0){
    end.x=j===2?-1.1:1.1;end.y=-y+.04;end.z=j===2?5.5:6.5;
  }
  yardTargets.push(start,end);
  return {a,b,meters:Math.hypot(end.x-start.x,end.y-start.y,end.z-start.z),role:i<3?'fit':'check',zone:['Cubierta oeste','Patio','Cubierta este'][j]};
});

const roomTargets=[],roomLines=Array.from({length:23},(_,i)=>{
  const a='A'+i,b='B'+i,x=i%5-2,y=Math.floor(i/5)*.52-1.1,z=i%2===0?-4:4;
  const p={id:a,x,y,z},q={id:b,x:-x+.45,y:y+.27,z:i%3===0?-z:z};
  roomTargets.push(p,q);
  return {a,b,meters:Math.hypot(q.x-x,q.y-y,q.z-z),role:i<3?'fit':'check',zone:z<0?'Entrada':'Fondo'};
});
const walk=rig.map(({x,y,z},i)=>({x:x*.77,y:y*.36,z:z*1.5+.13*(i-4)}));

function chunk(name,data){
  const b=Buffer.alloc(12+data.length);
  b.writeUInt32BE(data.length);b.write(name,4);data.copy(b,8);
  b.writeUInt32BE(crc32(b.subarray(4,-4)),b.length-4);return b;
}
function texture(x,y,z){
  let value=0;
  for(const scale of [6,18,54]){
    let hash=Math.imul(Math.floor(x*scale),73856093)^Math.imul(Math.floor(y*scale),19349663)^Math.imul(z*scale,83492791);
    hash=Math.imul(hash^(hash>>>16),0x7feb352d);
    value+=((hash^(hash>>>15))&255);
  }
  return value/3;
}
function panorama({x,y,z}){
  const width=1536,height=width/2;
  const bytes=Buffer.alloc((width+1)*height);
  for(let j=0;j<height;j++){
    const lat=Math.PI*((j+.5)/height-.5),dy=Math.sin(lat),r=Math.cos(lat);
    for(let i=0;i<width;i++){
      const lon=2*Math.PI*((i+.5)/width-.5),dx=r*Math.sin(lon),dz=r*Math.cos(lon);
      const tx=(Math.sign(dx)*3.6-x)/dx,ty=(Math.sign(dy)*1.7-y)/dy,tz=(Math.sign(dz)*4-z)/dz;
      const t=Math.min(tx,ty,tz);
      bytes[j*(width+1)+1+i]=t===tx?texture(z+t*dz,y+t*dy,Math.sign(dx)*2)
        :t===ty?texture(x+t*dx,z+t*dz,Math.sign(dy)*3):texture(x+t*dx,y+t*dy,Math.sign(dz)*4);
    }
  }
  return png(bytes,width,height);
}
function direction(point,camera,cameras){
  const {index,width,height}=camera,p=cameras[index];
  const dx=point.x-p.x,dy=point.y-p.y,dz=point.z-p.z;
  // The meridian at +π is the first column of the next revolution.
  return {index,id:point.id,x:(width*(.5+Math.atan2(dx,dz)/(2*Math.PI)))%width,
    y:height*(.5+Math.atan2(dy,Math.hypot(dx,dz))/Math.PI)};
}
function render({x,y,z,a,b,c,d}){
  const bytes=Buffer.alloc((width+1)*height);
  for(let j=0;j<height;j++){
    const v=(j+.5-height/2)/f,w=c-d*v;
    for(let i=0;i<width;i++){
      const u=(i+.5-width/2)/f,depth=a*w-b*u;
      const dx=(a*u+b*w)/depth,dy=(c*v+d)/depth;
      const plane=x+(5.5-z)*dx<-.6?5.5:x+(6.5-z)*dx>.6?6.5:8;
      bytes[j*(width+1)+1+i]=texture(x+(plane-z)*dx,y+(plane-z)*dy,plane);
    }
  }
  return png(bytes,width,height);
}
function png(bytes,width,height){
  const header=Buffer.alloc(13);header.writeUInt32BE(width);header.writeUInt32BE(height,4);header[8]=8;
  return Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),chunk('IHDR',header),
    chunk('IDAT',deflateSync(bytes)),chunk('IEND',Buffer.alloc(0))]);
}

function project(target,pose,cameras){
  const {index,original,intrinsics}=pose,{x,y,z,a,b,c,d}=cameras[index];
  const dx=target.x-x,dy=target.y-y,dz=target.z-z;
  const w=b*dx+a*dz,depth=d*dy+c*w;
  const px=width/2+f*(a*dx-b*dz)/depth,py=height/2+f*(c*dy-d*w)/depth;
  if(px<0||py<0||px>=width||py>=height)return;
  // Convert the known pixel to the same undistorted frame used in Studio.
  assert.equal(original.model,'SIMPLE_RADIAL');
  const [focal,mx,my,k]=original.params,[fx,fy,cx,cy]=intrinsics;
  const u=(px-mx)/focal,v=(py-my)/focal;
  let r=1;
  for(let i=0;i<8;i++)r=1+k*(u*u+v*v)/(r*r);
  const sx=cx+fx*u/r,sy=cy+fy*v/r;
  if(sx>=0&&sy>=0&&sx<pose.width&&sy<pose.height)return {id:target.id,index,x:sx,y:sy};
}

// The synthetic room is a closed rectangular shell. Recover coordinates
// from the first calibrated station and the fitted scale only. Check each
// vertex against finite walls, including corners, separately from the marks.
function verifyRoom(bytes,poses,scale,cameras){
  const {plyHeader}=require('../../packages/render-three/workers/PointCloudReader.mjs');
  const {start,width,count}=plyHeader(bytes.subarray(0,65536));
  assert.equal(start+count*width,bytes.length);
  const p=poses[0],eye=cameras[p.index],axes=[p.right,p.up.map(v=>-v),p.forward];
  const origin=[eye.x,eye.y,eye.z],half=[3.6,1.7,4],distances=[];
  const faces=Array.from({length:6},()=>new Set());
  for(let k=start;k<bytes.length;k+=width){
    const local=p.eye.map((c,i)=>bytes.readFloatLE(k+4*i)-c);
    const pos=axes.map((axis,i)=>origin[i]+scale*axis.reduce((s,v,j)=>s+v*local[j],0));
    const d=pos.map((v,i)=>Math.abs(v)-half[i]);
    const closest=Math.max(...d),axis=d.indexOf(closest);
    const gap=closest<=0?-closest:Math.hypot(...d.map(a=>Math.max(0,a)));
    assert(Number.isFinite(gap));
    distances.push(gap*1000);
    // 8 × 8 cells per face count only observed geometry within 4 cm.
    if(gap<=.04){
      const cell=i=>Math.max(0,Math.min(7,Math.floor((pos[i]/half[i]+1)*4)));
      faces[axis*2+Number(pos[axis]>0)].add(cell((axis+1)%3)*8+cell((axis+2)%3));
    }
  }
  distances.sort((a,b)=>a-b);
  const pct=q=>distances[Math.ceil(count*q)-1];
  const result={count,medianMm:pct(.5),p95Mm:pct(.95),maxMm:pct(1),cells:faces.map(face=>face.size)};
  console.log({roomDistance:result});
  assert(faces.every(face=>face.size>=48)&&result.cells.reduce((a,b)=>a+b,0)>=346,
    'Cover at least 90% of the synthetic room and 75% of each face.');
  assert(result.p95Mm<40,'Most vertices must stay close to the six synthetic room surfaces.');
  return result;
}

function verifyScan(directory,geometry,scale,cameras){
  const {id,poses,stats,frames}=geometry;
  assert.equal(poses.length,rig.length);assert.equal(frames.length,rig.length);
  assert(stats.scan.added>=5000&&stats.points>stats.scan.anchors);
  const bytes=fs.readFileSync(path.join(directory,'photo-jobs',id,'points.ply'));
  const {plyHeader}=require('../../packages/render-three/workers/PointCloudReader.mjs');
  const {start,width,count}=plyHeader(bytes.subarray(0,65536));
  assert.equal(count,stats.points);assert.equal(start+count*width,bytes.length);
  // Independently map reconstructed vertices into the synthetic first camera.
  // Heights refer to the closest of three horizontal planes, not complete 3D accuracy.
  const p=poses[0],r=cameras[p.index],distances=[];
  const zAxis=p.right.map((v,i)=>-r.b*v+r.a*(r.d*p.up[i]+r.c*p.forward[i]));
  for(let k=start;k<bytes.length;k+=width){
    const z=r.z+scale*zAxis.reduce((sum,v,i)=>sum+v*(bytes.readFloatLE(k+4*i)-p.eye[i]),0);
    distances.push(1000*Math.min(Math.abs(z-5.5),Math.abs(z-6.5),Math.abs(z-8)));
  }
  distances.sort((a,b)=>a-b);
  const pct=f=>distances[Math.ceil(count*f)-1];
  const statsZ={count,medianMm:pct(.5),p95Mm:pct(.95),maxMm:pct(1)};
  console.log({planeDistance:statsZ});
  assert(pct(.95)<40,'The depth surface drifted on the synthetic yard.');
  return statsZ;
}

async function run(indoor,repeat){
  const [site,mode,name,base,frame,projectMark,lines,targets]=indoor?
    ['interior','sphere','Sala de ensayo',walk,panorama,direction,roomLines,roomTargets]:
    ['exterior','aerial','Patio de ensayo',rig,render,project,yardLines,yardTargets];
  // Re-render every view from an independently displaced rig. Reuse only
  // the physical targets and camera intrinsics, never aligned coordinates.
  const cameras=!repeat?base:base.map((p,i)=>({...p,x:p.x+.062*Math.cos(i*.9),
    y:p.y+.052*Math.sin(.5+i),z:p.z+.075}));
  const plan={site,name,source:'trial',toleranceMm:15,lines};
  const dataDir=fs.mkdtempSync(path.join(os.tmpdir(),'studio-yard-'));
  const api=createPhotoJobs({store:{dataDir},studio:{requireEditor:()=>({id:'qa'})},
    json:(_,status,data)=>data,readBody:async req=>req.data});
  const send=(method,url='',data,res={})=>api.handle({method,data,studioWriteGuard(){}},res,'/studio/photos'+url);
  try{
    const {id}=await send('POST','',{total:cameras.length,mode,scan:!indoor,output:'points',profile:'proof',plan});
    const url='/'+id;
    for(const pose of cameras)await send('POST',url+'/image',frame(pose));
    const deadline=Date.now()+600000;
    let job;
    do{
      await wait(200);job=await send('GET',url);
      if(job.error)throw Error(job.error);
      if(Date.now()>deadline)throw Error('Tiempo de espera agotado.');
    }while(job.state!=='ready');
    const {poses,revision}=await send('GET',url+'/review');
    assert.equal(poses.length,cameras.length);
    for(const camera of poses){
      let picture;
      await send('GET',url+'/station-'+camera.index,null,{writeHead(){},end(body){picture=body;}});
      assert.equal(picture.readUInt32BE(16),camera.width);
      assert.equal(picture.readUInt32BE(20),camera.height);
    }
    const marks=targets.flatMap(t=>poses.map(p=>projectMark(t,p,cameras)).filter(Boolean));
    const report=await send('POST',url+'/review',{revision,marks,issues:[],inspected:true});
    const {validation,result}=report;
    const plane=indoor?
      verifyRoom(fs.readFileSync(path.join(dataDir,'photo-jobs',id,'points.ply')),poses,report.scale,cameras):
      verifyScan(dataDir,await send('GET',url+'/geometry'),report.scale,cameras);
    assert.equal(plane.count,job.stats.points);
    if(indoor){
      const {added,anchors,points,directions,stations,confirmed}=job.stats.spherical;
      assert.equal(anchors+added,points);
      assert.equal(directions,6);
      assert(stations>=3&&stations<=cameras.length);
      assert(confirmed>=5000&&confirmed<=added,'Expected overlapping depth fields from distinct triplets.');
      assert(points>30000,'Expected a denser cloud for the textured room.');
    }
    assert.equal(report.support?.tested,targets.length);
    assert.equal(report.support.vertexCount,job.stats.points);
    console.log('Targets with nearby cloud samples',report.support.nearby,'/',report.support.tested);
    const restored=await send('GET',url+'/review');
    assert.deepEqual(restored.saved,report);
    assert.equal(report.inputSha256.length,cameras.length);
    console.log(JSON.stringify({trial:plan.name,toleranceMm:plan.toleranceMm,stats:job.stats,observations:marks.length,
      result,validation,missing:report.targets.filter(t=>t.reason)},null,2));
    assert.equal(validation.count,20);
    assert.equal(result,'trial');
    assert.equal(report.receipt.result,'trial');
    assert(validation.maxMm<=plan.toleranceMm);
    const checked=await evidence.read(JSON.parse(JSON.stringify(report)),restored);
    if(process.argv.includes('--reports')){
      const dir=path.resolve(__dirname,'../../data/qa-studio/controles-ensayo');
      fs.mkdirSync(dir,{recursive:true});
      const base=path.join(dir,site+(repeat?'-B':'-A'));
      fs.writeFileSync(base+'.json',JSON.stringify(report,null,2));
      if(plane)fs.writeFileSync(base+'-planos.json',JSON.stringify(plane,null,2));
    }
    return checked;
  }finally{
    api.close();
    fs.rmSync(dataDir,{recursive:true,force:true,maxRetries:3});
  }
}
async function measure(indoor){
  const a=await run(indoor,false);
  if(!process.argv.includes('--repeat'))return;
  const b=await run(indoor,true),diff=evidence.compare(a,b);
  console.log(JSON.stringify({site:a.plan.site,first:a.validation,second:b.validation,repeat:diff.validation,status:diff.status}));
  assert.equal(diff.validation.count,20);
  assert.equal(diff.status,'trial');
}
(process.argv.includes('--scanner')?measure(false):measure(true).then(()=>measure(false))).catch(e=>{console.error(e);process.exitCode=1;});
