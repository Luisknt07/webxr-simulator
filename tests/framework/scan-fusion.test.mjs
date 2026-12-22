import test from 'node:test';
import assert from 'node:assert/strict';
import {fuseSurface} from '../../packages/scene-capture/ScanPanorama.mjs';
import {observedSurface,surfaceGlb} from '../../packages/scene-capture/PhotoSurface.mjs';
import {gridTopology,identity,toScene,triangulateGrid} from '../../packages/scene-capture/ScanStructure.mjs';
import {compareDepth,detailSector,preserveRegions} from '../../packages/scene-capture/SurfaceReview.mjs';
import {measuredGrid,depthField} from '../../packages/scene-capture/DenseDepth.mjs';
import {refinedGeometry,refinementPlan,replaceSurfaces,restoreSurfaces} from '../../packages/scene-capture/RefineSweep.mjs';
import {modelKey,newProject,scanStore} from '../../packages/scene-capture/ScanStore.mjs';
import {fusionSources} from '../../packages/scene-capture/PointFusion.mjs';
import {ScanProject} from '../../apps/public-viewer/ScanProject.js';

// A dimensioned two-sided doorway with independent oblique inspection views.
// Coordinates are test units. No camera in the inspection set enters fusion.
const step=.02;
function capture(index,x,{reverse=false,fill=false,depth=2,dx=0,chair=true,tilt=0}={}){
  const positions=[],uv=[],triangles=[],observed=[];
  const width=480,height=360,focal=270,sign=reverse?-1:1,eye=reverse?-4:0;
  function rectangle(x0,y0,nx,ny,z,measured){
    const base=observed.length;
    for(let j=0;j<=ny;j++)for(let i=0;i<=nx;i++){
      const X=x0+i*step,Y=y0-j*step,Z=-z+tilt*(X-x0);
      positions.push(X,Y,Z);observed.push(+measured);
      const d=sign*(eye-Z);
      uv.push(.5+sign*(X-x)*focal/(width*d),.5-Y*focal/(height*d));
      if(i===nx||j===ny)continue;
      const a=base+j*(nx+1)+i,b=a+1,c=a+nx+1,d0=c+1;
      if(reverse)triangles.push(a,b,c,b,d0,c);
      else triangles.push(a,c,b,b,c,d0);
    }
  }
  rectangle(-1.2+dx,1,40,100,depth,!fill);rectangle(.4+dx,1,40,100,depth,!fill);
  rectangle(-.4+dx,1,40,15,depth,!fill);
  if(!reverse&&chair){
    rectangle(-.80,-.18,2,36,1.48,!fill);rectangle(-.64,-.18,2,36,1.48,!fill);
    rectangle(-.86,-.10,16,4,1.48,!fill);
  }
  return {index,width,height,focal,refs:[index+30,index,index+50],transform:{offset:[x,0,eye],
    basis:[[sign,0,0],[0,1,0],[0,0,sign]],scale:1},count:observed.length,
    observed:Uint8Array.from(observed),uv:Float32Array.from(uv),
    positions:Float32Array.from(positions),triangles:Uint16Array.from(triangles)};
}
const room=(both=true)=>[...[-.08,0,.08].map((x,i)=>capture(i,x)),
  ...both?[-.08,0,.08].map((x,i)=>capture(i+3,x,{reverse:true})):[]];

function cut(layers,y,observedOnly=true){
  const lines=[];
  for(const {positions:p,triangles:t,observed} of layers){
    for(let k=0;k<t.length;k+=3){
      if(observedOnly&&!(observed[t[k]]&&observed[t[k+1]]&&observed[t[k+2]]))continue;
      const points=[];
      for(let j=0;j<3;j++){
        const a=3*t[k+j],b=3*t[k+(j+1)%3];
        if((p[a+1]>y)===(p[b+1]>y))continue;
        const w=(y-p[a+1])/(p[b+1]-p[a+1]);
        points.push([p[a]+w*(p[b]-p[a]),p[a+2]+w*(p[b+2]-p[a+2])]);
      }
      if(points.length===2)lines.push(points);
    }
  }
  return lines;
}
function inspectDoor(layers,eye,reverse,observedOnly=true){
  const lines=cut(layers,.103,observedOnly);
  let left=-Infinity,right=Infinity,blocked=0;
  const errors=[],z=reverse?-4:0;
  for(let k=-200;k<200;k++){
    const x=(k+.5)/200;
    let nearest=Infinity;
    for(const [[ax,az],[bx,bz]] of lines){
      const dx=bx-ax,dz=bz-az,s=(x-eye)/(-2-z);
      const u=(eye-ax+s*(az-z))/(dx-s*dz);
      if(u<0||u>1||!Number.isFinite(u))continue;
      const t=(az+u*dz-z)/(-2-z);
      if(t>0)nearest=Math.min(nearest,t);
    }
    if(nearest===Infinity)continue;
    if(x<0)left=Math.max(left,x);else right=Math.min(right,x);
    if(Math.abs(x)<.4-step)blocked++;else if(Math.abs(x)>.4+step)errors.push(Math.abs(nearest-1));
  }
  return {width:right-left-.005,center:(left+right)/2,blocked,errors};
}

test('both faces of a doorway remain open from reserved oblique positions with and without inferred faces',()=>{
  const group=room(),input=group.map(m=>m.positions.slice());
  const mesh=fuseSurface(group,group,416);
  assert(mesh?.length);
  const measured=mesh.map(observedSurface).filter(Boolean);
  assert(mesh.reduce((s,m)=>s+m.triangles.length,0)<group.reduce((s,m)=>s+m.triangles.length,0)*.55);
  for(const side of [true,false])for(const eye of [-.17,.14])for(const layers of [group,mesh,measured]){
    const shot=inspectDoor(layers,eye,side,false);
    assert.equal(shot.blocked,0);
    assert(Math.abs(shot.width-.8)<step);
    assert(Math.abs(shot.center)<step);
    assert(shot.errors.length>=228);
    assert(Math.max(...shot.errors)<.005);
  }
  for(const m of mesh){
    assert(m.support.length>=1);
    assert(m.support.every(i=>i!==m.index));
    assert.equal(m.positions.length,3*m.count);
    assert(m.triangles.every(id=>id<m.count));
    assert(m.uv.every(v=>v>=0&&v<=1));
  }
  group.forEach((m,j)=>assert.deepEqual(m.positions,input[j]));
});
test('two thin chair legs remain separate from each other and the wall behind them',()=>{
  const group=room(false),mesh=fuseSurface(group,group);
  const lines=cut(mesh,-.487);
  const depths=x=>lines.filter(([[a],[b]])=>x>Math.min(a,b)&&x<Math.max(a,b)).map(l=>-l[0][1]);
  for(const x of [-.789,-.613]){
    assert(depths(x).some(z=>Math.abs(z-1.48)<.005));
  }
  assert(depths(-.717).every(z=>Math.abs(z-2)<.005));
  assert(depths(-.717).length);
  assert(lines.every(([a,b])=>Math.abs(a[1]-b[1])<.01));
});
test('camera duplicates cannot create support and proposals cannot move a measured plane',()=>{
  const group=room(false);
  const repeated=group.map(m=>({...group[0],index:m.index}));
  assert.equal(fuseSurface(repeated,repeated),undefined);
  const estimates=Array.from({length:5},(_,i)=>capture(10+i,.11+i*.02,{fill:true,depth:1.82,chair:false}));
  const layers=[...group,...estimates];
  const fused=fuseSurface(layers,layers);
  assert(fused?.length);
  for(const m of fused){
    if(m.index>2)assert.equal(m.measured,0);
    for(let j=0;j<m.count;j++)if(m.observed[j]){
      const z=-m.positions[3*j+2];
      assert(Math.abs(z-2)<.001||Math.abs(z-1.48)<.001);
    }
  }
  const none=group.map(m=>({...m,visualOnly:true}));
  assert.equal(fuseSurface(none,group),undefined);
});
test('a local pair at a false scale cannot cover a doorway seen through independent cameras',async()=>{
  const stable=[-.12,-.04,.04,.12].map((x,i)=>capture(i,x,{chair:false}));
  const near=[-.02,.02].map((x,i)=>capture(i+4,x,{depth:1.2,chair:false}));
  const group=[...stable,...near],fused=fuseSurface(group,group);
  assert.deepEqual(fused[0].deferred.map(d=>d.index),[4,5]);
  assert.deepEqual(fusionSources(group,fused),stable);
  assert.equal(fusionSources(group),group);
  assert(fused.every(m=>m.index<4&&!m.support.some(i=>i>=4)));
  assert.equal(inspectDoor(fused,.18,false).blocked,0);
  const pure=fused.map(observedSurface).filter(Boolean);
  const glb=Buffer.from(await surfaceGlb(pure,pure.map(()=>new Blob([new Uint8Array(4)]))).arrayBuffer());
  const doc=JSON.parse(glb.toString('utf8',20,20+glb.readUInt32LE(12)));
  assert.deepEqual(doc.scenes[0].extras.excludedDepthViews,[5,6]);
  // Repeated cameras and photos without measured depth cannot cast extra votes.
  const weak=[...near,stable[0],{...stable[0],index:6},capture(7,.09,{fill:true})];
  const mixed=fuseSurface(weak,weak);
  assert(mixed?.length);
  assert.equal(mixed[0].deferred,undefined);
});
test('neighbourhoods tolerate different relative camera scales and preserve the common world scale',()=>{
  for(const scale of [.1,1,11]){
    const group=room();
    for(const m of group){
      m.transform.scale=scale*(1+m.index*.05);
      m.transform.offset=m.transform.offset.map(x=>x*scale);
      m.positions=m.positions.map(x=>x*scale);
    }
    const result=fuseSurface(group,group);
    const normalised=result.map(m=>({...m,positions:m.positions.map(x=>x/scale)}));
    assert(Math.abs(inspectDoor(normalised,.13,true).width-.8)<step);
  }
});

function grid(inc=4,modify=()=>{}){
  const width=240,height=192,focal=234,spacing=inc;
  const cols=Math.floor((width-9)/spacing)+1,rows=Math.floor((height-9)/spacing)+1;
  const depth=new Float32Array(cols*rows);
  for(let j=0;j<rows;j++)for(let i=0;i<cols;i++){
    const x=4+i*spacing,y=4+j*spacing;
    depth[j*cols+i]=modify(x,y)??(x>=76&&x<=88?1:.5);
  }
  const m=triangulateGrid({width,height,focal,cols,rows,spacing},depth,depth.slice());
  m.index=1;m.refs=[0,1,2];m.rgb=new Uint8Array(m.count*3).fill(90);
  return toScene(m,{offset:[5,-3,.4],basis:identity(),scale:1.7});
}
test('a local depth loss and a missing thin object veto an otherwise denser result',()=>{
  const a=grid(),prior=depthField(a);
  const clean=compareDepth(prior,grid(2));
  assert.deepEqual(clean.protected,[]);
  assert.equal(clean.median,0);assert.equal(clean.worstTen,0);
  const changed=grid(2,(x,y)=>x>=76&&x<=88 ? .5:x>162&&x<199&&y>96&&y<144 ? .38:undefined);
  assert(changed.measured>a.measured);
  const bad=compareDepth(prior,changed);
  assert.equal(bad.median,0);
  assert(bad.zones.some(z=>z.reason==='borde'));
  assert(bad.zones.some(z=>z.reason==='profundidad'));
  assert(bad.max>.25&&bad.worstTen>.1);
  assert(bad.protected.includes(16));
  const missing=compareDepth(prior,grid(2,(x,y)=>x>162&&x<199&&y>96&&y<144?0:undefined));
  assert(missing.zones.some(z=>z.reason==='pérdida'));
  const onlyFill=grid(2);
  onlyFill.observed.fill(0);
  const report=compareDepth(prior,onlyFill);
  assert.equal(report.common,0);assert.equal(report.newRays,0);assert.equal(report.p90,null);
});
test('local rollback restores protected rays and their evidence only on a matching lattice',()=>{
  const a=grid(2),prior={...depthField(a),grid:a.grid};
  const candidate=grid(2,(x,y)=>x>=162&&x<199&&y>96&&y<144 ? .35:undefined);
  const report=compareDepth(prior,candidate);
  assert.deepEqual(report.protected,[16]);
  const keep=preserveRegions(prior,candidate,report.protected);
  assert(keep);
  assert.deepEqual(keep.surface,prior.grid);
  assert.deepEqual(keep.evidence,prior.depth);
  assert.equal(preserveRegions(prior,grid(4),[16]),undefined);
  assert.equal(preserveRegions(prior,{...candidate,width:candidate.width+1},[16]),undefined);
});
test('a selected patch preserves every boundary, observation grid, photo ID and GLB index',async()=>{
  const base=grid(6),fine=grid(2);fine.refs=[3,1,4];
  const patch=detailSector(base,fine,14);
  assert(patch&&patch.count>base.count);
  assert.deepEqual(patch.positions.slice(0,base.count*3),base.positions);
  assert.deepEqual(measuredGrid(patch),measuredGrid(base));
  assert.deepEqual(patch.refs,[0,1,2,3,4]);
  assert(patch.triangles.every(i=>i<patch.count));
  for(let i=base.count;i<patch.count;i++){
    assert.equal(Math.floor(patch.uv[2*i]*6)+6*Math.floor(patch.uv[2*i+1]*4),14);
    assert.equal(patch.observed[i],1);
  }
  assert.equal(detailSector(base,fine,-1),undefined);
  const glb=Buffer.from(await surfaceGlb([patch],[new Blob([new Uint8Array(4)])]).arrayBuffer());
  const data=JSON.parse(glb.toString('utf8',20,20+glb.readUInt32LE(12)));
  assert.equal(data.nodes[0].extras.sector,15);
  assert.deepEqual(data.nodes[0].extras.photos,[1,2,3,4,5]);
});
test('a worker completing a different view cannot silently recreate rejected faces from the old grid',()=>{
  const source=grid(4);
  const cut=3*Math.floor(source.triangles.length/7);
  source.triangles=Uint16Array.from([...source.triangles.slice(0,cut),...source.triangles.slice(cut+3)]);
  const model={groups:[[source]],registration:[{stations:[]}]};
  const [plan]=structuredClone(refinementPlan(model));
  assert.equal(plan.surfaces[0].topology.byteLength,source.rows*source.cols);
  const [restored]=refinedGeometry(plan,[],0);
  assert.equal(restored.triangles.length,source.triangles.length);
  assert.deepEqual(gridTopology(restored),gridTopology(source));
  assert.deepEqual(measuredGrid(restored),measuredGrid(source));
});
test('only a changed component is replaced, and undo is atomic after reopening a route',async t=>{
  const a=grid(6),b=grid(2),base={groups:[[a],[grid()]],fused:[[a],[]],registration:[{},{}]};
  const patch=detailSector(a,b,14);
  const changed=replaceSurfaces(base,[{group:0,slot:0,mesh:patch}],[[patch]]);
  assert.equal(changed.groups[1][0],base.groups[1][0]);
  assert.equal(changed.fused[1],base.fused[1]);
  assert.equal(changed.registration,base.registration);
  assert.deepEqual(restoreSurfaces(changed).groups,base.groups);
  const drift={...b,transform:{...b.transform,scale:2}};
  assert.throws(()=>replaceSurfaces(base,[{group:0,slot:0,mesh:drift}]),/marco/);
  const controller=new AbortController();t.after(()=>controller.abort());
  const session=new ScanProject(controller.signal);
  session.render=()=>{};session.process=()=>{};session.store=await scanStore();
  const p=newProject('Ensayo');
  await session.store.save(p,[[modelKey(p.routes[0]),structuredClone(changed)]]);
  await session.load(p);
  await assert.rejects(session.restoreModel(session.model,AbortSignal.abort()),{name:'AbortError'});
  assert.equal(session.model.groups[0][0].detailPatch.region,14);
  await session.restoreModel(session.model,controller.signal);
  await session.load(p);
  assert.deepEqual(session.model.groups,base.groups);
  assert.equal(session.model.previous,undefined);
});
