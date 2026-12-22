import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import evidence from '../../packages/project-model/shared/survey-evidence.cjs';
import survey from '../../packages/project-model/shared/capture-survey.cjs';
import twin from '../../packages/tools/editor/src/TwinPackage.cjs';
import cloud from '../../packages/project-model/shared/point-cloud.cjs';
import {validateDocument} from '../../apps/api/server/validation.js';

// Known geometry, independent of the reconstruction or any points it predicts.
// In the spherical fixture some targets cross the longitude seam between views.
const near=(v,expected)=>assert(Math.abs(v-expected)<1e-7,`${v} != ${expected}`);
function fixture(sphere=false,spacing=1){
  const source={name:'Ensayo',site:sphere?'interior':'exterior',source:'trial',toleranceMm:10,lines:[]};
  const poses=[-1,0,1].map((x,index)=>({
    index,eye:[spacing*x,spacing*(index%2)*.25,0],right:[1,0,0],up:[0,1,0],forward:[0,0,-1],
    ...(sphere?{projection:'sphere',width:4096,height:2048}:{projection:'pinhole',intrinsics:[850,840,800,500],width:1600,height:1000})
  }));
  const raw={marks:[],issues:[],inspected:true};
  function point(id,p){
    for(const {eye,index} of poses){
      const [u,v,z]=p.map((n,j)=>n-eye[j]);
      const x=sphere?2048+2048*Math.atan2(u,-z)/Math.PI:800-850*u/z;
      const y=sphere?1024-2048*Math.atan2(v,Math.hypot(u,z))/Math.PI:500+840*v/z;
      raw.marks.push({id,index,x,y});
    }
  }
  for(let i=0;i<23;i++){
    const a='A'+i,b='B'+i,sign=sphere&&i%2===0?1:-1;
    const p=[i*.061-.69,i%5*.24-.6,sign*(4+.09*i)],delta=[.4+i*.01,.3,sign*(.13+.02*i)];
    point(a,p);point(b,p.map((n,j)=>n+delta[j]));
    source.lines.push({role:i<3?'fit':'check',zone:i%2?'Norte':'Sur',a,b,meters:2.5*Math.hypot(...delta)});
  }
  return {source,poses,raw,run:coverage=>survey.review(source,poses,raw,coverage)};
}

test('a separate fixed plan requires an explicit tolerance, 3 adjustments and at least 20 distinct holdouts',()=>{
  const {source}=fixture(),plan=changes=>survey.plan({...source,...changes});
  for(const value of [undefined,null,'10',0,Infinity,NaN,-1,10001])assert.throws(()=>plan({toleranceMm:value}),/tolerancia/);
  for(const lines of [source.lines.slice(0,-1),source.lines.slice(1)])assert.throws(()=>plan({lines}),/20/);
  assert.throws(()=>plan({source:'other'}),/origen/);
  const lines=source.lines;
  assert.throws(()=>plan({lines:[...lines,{...lines[4],a:'B4',b:'A4'}]}),/repetida/);
  lines[3].b='A2';assert.throws(()=>plan({}),/ajustar y comprobar/);
  assert.deepEqual(survey.parseSheet('\uFEFFuso;desde;hasta;metros;zona\r\najuste;a1;b2;2,415;Salón\ncontrol\tc\td\t5.3\tCalle'),[
    {role:'fit',a:'A1',b:'B2',meters:2.415,zone:'Salón'},{role:'check',a:'C',b:'D',meters:5.3,zone:'Calle'}
  ]);
  for(const s of ['a;b;c;2;Sala','ajuste;a;b;;Test','control;a;b;1.3m;Test'])assert.throws(()=>survey.parseSheet(s),/Fila/);
});

for(const sphere of [false,true])test('known '+(sphere?'360 interior':'perspective exterior')+' distances remain trials at zero residual',()=>{
  const r=fixture(sphere).run();
  assert.equal(r.result,'trial');near(r.scale,2.5);
  assert.equal(r.validation.count,20);assert.equal(r.adjustment.count,3);
  for(const t of r.targets){assert.equal(t.views,3);assert(t.angle>3);assert(t.errorPx<.001);}
  for(const key of ['medianMm','maxMm','p95Mm','rmseMm','biasMm'])near(r.validation[key],0);
  assert.deepEqual(r.zones.map(z=>z.count),[10,10]);
});

test('control errors never change the fit, outliers cannot be discarded and the signed bias is reported in mm',()=>{
  const {source,raw,run}=fixture();
  source.source='field'; // model the field branch only in unit tests
  source.lines[4].meters-=.01;
  assert.equal(run().result,'passed');
  source.lines[5].meters+=.03;
  const r=run(),v=r.validation;
  near(r.scale,2.5);assert.equal(r.result,'outside');
  near(v.medianMm,0);near(v.maxMm,30);near(v.p95Mm,10);near(v.biasMm,-1);near(v.rmseMm,Math.sqrt(50));
  assert.equal(v.count,20);assert.equal(v.over,1);assert.equal(r.zones[0].over,1);
  raw.marks.pop();
  const short=run();assert.equal(short.result,'incomplete');assert.equal(short.validation.missing,1);
  assert.equal(short.validation.over,1);assert.equal(short.validation.planned,20);
  raw.marks.shift();assert.equal(run().scale,null);
});

test('a bad adjustment, a coverage gap, pending repairs or unchecked surfaces prevent acceptance',()=>{
  const {source,raw,run}=fixture();
  source.source='field';
  source.lines[0].meters+=.05;
  assert.equal(run().adjustment.over,1);assert.equal(run().result,'outside');near(run().scale,2.5);
  source.lines[0].meters-=.05;
  for(const coverage of [{weak:[[1,2,3]]},{missing:[4]}])assert.equal(run(coverage).result,'review');
  raw.inspected=false;assert.equal(run().result,'review');raw.inspected=true;
  for(const kind of ['estimated','hole','distortion','resolved']){
    raw.issues=[{index:1,zone:'Salón',kind,note:'Techo'}];
    assert.equal(run().result,kind==='resolved'?'passed':'review');
  }
});

test('triangulation flags weak geometry, aliases, misclicks, unknown frames and repeated observations',()=>{
  assert.match(fixture(false,0).run().targets[0].reason,/coincidentes/);
  assert.match(fixture(false,.005).run().targets[0].reason,/angular/);
  const {raw,run}=fixture(),marks=raw.marks;
  marks[0].x+=40;assert.match(run().targets[0].reason,/puntería/);marks[0].x-=40;
  marks.push(marks[0]);assert.throws(run,/una marca/);marks.pop();
  for(const changes of [{id:'Z'},{index:5},{x:-1},{y:1001},{x:1600},{y:1000},{x:NaN}]){
    marks.push({...marks[0],...changes});assert.throws(run,/fuera/);marks.pop();
  }
  for(let j=0;j<3;j++)marks[18+j]={...marks[j],id:'A3'};
  const r=run();near(r.scale,2.5);
  assert.match(r.targets[6].reason,/ajuste/);assert.equal(r.validation.missing,1);
  assert.equal(r.result,'incomplete');
});

test('the stored scene recomputes the result and units, excluding marks, zone notes and photo evidence',async()=>{
  const {source,run}=fixture();
  const save=pointCloud=>validateDocument({
    format:'hello-webxr-editor',version:1,rooms:{},imports:[{id:'lidar',path:'mapping/points.ply'}],
    studio:{version:1,environments:[{roomId:'hall',pointCloud}]}
  },v=>v).studio.environments[0].pointCloud;
  const build=()=>{
    const r=run();
    return survey.receipt({...source,id:randomUUID(),revision:1,pending:r.pending,pairs:r.rows.map(l=>[l.role,l.meters,l.model])});
  };
  const trial=build();
  const draft=save({asset:'lidar',survey:{...trial,scale:5,result:'passed',marks:[],note:'private'}});
  assert.deepEqual(draft.survey,trial);assert.equal(draft.units,1);assert.equal(trial.result,'trial');
  source.source='field';
  const result=build(),valid={asset:'lidar',survey:result,units:result.scale};
  const saved=save(valid);assert.equal(saved.survey.result,'passed');near(saved.units,2.5);
  assert.deepEqual(cloud.normalize(JSON.parse(JSON.stringify(saved))),saved);
  const file=await twin.pack(saved,[],{
    imports:[{id:'lidar',path:'mapping/points.ply'}],getURL:()=>'data:application/octet-stream,ply'
  });
  const archive=await twin.open(file);
  assert.equal(archive.files.length,1);
  const restored=archive.restore([{id:'new-cloud',path:'data/reloaded.ply'}]).pointCloud;
  assert.equal(restored.asset,'new-cloud');
  assert.deepEqual(restored.survey,saved.survey);near(restored.units,2.5);
  assert.throws(()=>save({...valid,units:1}));
  assert.throws(()=>save({...valid,survey:{...result,toleranceMm:null}}));
  result.pairs.at(-1)[1]+=1;
  assert.equal(survey.receipt(result).result,'outside');
  assert.throws(()=>save(valid));
});

const visit={operator:'OP-1',date:'2026-12-01',device:'CAM-1',instrument:'R-1',
  resolutionMm:1,conditions:'Luz difusa',place:'Sala 1'};
test('new field registrations need a dated worksheet and a usable instrument before processing',()=>{
  const {source}=fixture();
  const plan={...source,source:'field'};
  assert.throws(()=>survey.register(plan),/ficha/);
  for(const key of Object.keys(visit))assert.throws(()=>survey.register({...plan,field:{...visit,[key]:null}}));
  for(const changes of [{date:'2026-02-30'},{resolutionMm:11},{resolutionMm:0},{operator:' '}])
    assert.throws(()=>survey.register({...plan,field:{...visit,...changes}}));
  assert.deepEqual(survey.register({...plan,field:visit}).field,visit);
  const {raw,poses}=fixture(),preview=survey.locate(plan,poses,raw);
  assert.equal(preview.spread.check.axes.reduce((n,m)=>n+m),20);
  assert(!preview.validation&&!preview.result&&!preview.scale);
  assert(!preview.rows.some(r=>r.errorMm!=null));
  assert.throws(()=>survey.review(plan,[...poses,poses[0]],raw),/cámara/);
});

async function record(seed,modify=()=>{}){
  const {source,poses,raw}=fixture();
  source.source='field';source.field={...visit,operator:'OP-'+seed};
  modify(source,raw);
  const r=survey.review(source,poses,raw);
  const id=randomUUID(),revision=1,geometry=await evidence.geometry(new Blob(['cloud-'+seed]));
  const receipt=survey.receipt({...source,id,revision,geometry,pending:r.pending,pairs:r.rows.map(l=>[l.role,l.meters,l.model??null])});
  return evidence.seal({version:2,id,revision,geometry,receipt,poses,...r,
    inputSha256:poses.map(p=>(seed*10+p.index).toString(16).padStart(64,'0'))});
}

test('a report belongs to one ordered batch, camera solution, geometry, tolerance and review',async()=>{
  const original=await record(1);
  const clone=()=>JSON.parse(JSON.stringify(original));
  assert.equal((await evidence.read(clone(),original)).result,'passed');
  for(const change of [r=>r.inputSha256.reverse(),r=>r.poses[0].eye[0]=4,r=>r.plan.toleranceMm++,
    r=>r.geometry='1'.repeat(64),r=>r.marks[0].x++,r=>r.result='outside']){
    const altered=clone();change(altered);
    await assert.rejects(evidence.read(altered),/modificado/);
  }
  for(const change of [r=>r.inputSha256.reverse(),r=>r.plan.name='Otro',r=>r.poses[2].width++,r=>r.geometry='2'.repeat(64)]){
    const other=clone();change(other);await assert.rejects(evidence.read(original,other),/no coinciden/);
  }
  const dup=await record(2);dup.inputSha256[1]=dup.inputSha256[0];delete dup.reportSha256;
  await assert.rejects(evidence.read(await evidence.seal(dup)),/repetidas/);
});

test('repeatability compares the same distance even with reversed endpoints and stronger second tolerance',async()=>{
  const a=await record(1),b=await record(2,plan=>{
    plan.lines.reverse();plan.toleranceMm=6;
    for(const l of plan.lines)[l.a,l.b]=[l.b,l.a];
  });
  const diff=evidence.compare(a,b);
  assert.equal(diff.status,'passed');assert.equal(diff.toleranceMm,6);
  assert.equal(diff.validation.count,20);near(diff.validation.maxMm,0);
  assert.equal(evidence.compare(a,await record(3,p=>p.field.operator='op-1')).status,'repeat');
  assert.equal(evidence.compare(a,await record(4,(_,r)=>r.inspected=false)).status,'review');
  assert.equal(evidence.compare(a,await record(5,(_,r)=>r.marks.pop())).status,'incomplete');
  assert.equal(evidence.compare(a,await record(6,p=>p.lines[5].meters+=.025)).status,'outside');
  assert.throws(()=>evidence.compare(a,a),/independientes/);
  assert.throws(()=>evidence.compare(a,{...b,inputSha256:[b.inputSha256[0],a.inputSha256[1]]}),/repetida/);
  for(const change of [p=>p.field.place='Otro',p=>p.site='interior',p=>[p.lines[5].a,p.lines[6].a]=[p.lines[6].a,p.lines[5].a]]){
    const r=await record(7,change);assert.throws(()=>evidence.compare(a,r));
  }
  // Each survey separately meets ±10 mm, but their measurements differ by 12 mm.
  const left=structuredClone(a),right=structuredClone(b);
  left.rows[3].measured-=.006;right.rows.at(-4).measured+=.006;
  const out=evidence.compare(left,right);
  near(out.validation.maxMm,12);assert.equal(out.validation.over,1);assert.equal(out.status,'outside');
});

test('scene receipts bind to bytes and edits, survive a verified asset remap and omit field details',async()=>{
  const {receipt}=await record(8);
  const scan=cloud.normalize({asset:'lidar',up:'y',survey:{...receipt,asset:'lidar'},units:receipt.scale});
  assert.equal(scan.survey.result,'passed');
  assert(!JSON.stringify(scan).includes(visit.place));
  const props={style:'gray',size:1.4,exposure:1,reflection:.45};
  assert.equal(cloud.normalize({...scan,...props}).survey.result,'passed');
  for(const edit of [{asset:'other'},{up:'z'},{surface:'new-glb'},{cuts:[[.1,.1,.1,.4,.4,.4]]},{clip:[0,.2,0,1,1,1]}]){
    const stale=cloud.normalize({...scan,...edit});
    assert.equal(stale.survey.result,'changed');assert.equal(cloud.normalize(stale).survey.result,'changed');
  }
  assert.throws(()=>cloud.normalize({...scan,units:1}),/escala/);
  const library=txt=>({imports:[{id:'lidar',path:'mapping/points.ply'}],getURL:()=>'data:application/octet-stream,'+txt});
  await assert.rejects(twin.pack(scan,[],library('cloud-9')),/geometría/);
  const file=await twin.pack(scan,[],library('cloud-8'));
  const archive=await twin.open(file);
  const restored=archive.restore([{id:'new-id',path:'data/reloaded.ply'}]).pointCloud;
  assert.equal(restored.survey.asset,'new-id');assert.equal(restored.survey.result,'passed');
  const changed=new Blob([file.slice(0,-1),'9']);
  await assert.rejects(twin.open(changed),/geometría/);
});
