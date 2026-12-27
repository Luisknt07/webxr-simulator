import test from 'node:test';
import assert from 'node:assert/strict';
import {calibrateView,repairMesh} from '../../packages/tools/editor/src/NeuralSurface.mjs';
import {chooseViews,meshBounds} from '../../packages/tools/editor/src/ScanMesh.mjs';
import edit from '../../packages/tools/editor/src/ScanMeshControls.cjs';
import cloud from '../../packages/project-model/shared/point-cloud.cjs';
import twin from '../../packages/tools/editor/src/TwinPackage.cjs';

// A tilted surface with a missing square and a notch reaching the outside.
// The predicted inverse depth deliberately has a different gain and bias.
function panel(){
  const points=[],triangles=[],colors=[],n=65,step=1/(n-1);
  for(let i=0;i<n;i++)for(let j=0;j<n;j++){
    const a=i*n+j,x=j*step-.5,y=i*step-.5;
    points.push(x,y,.22*x-.12*y);colors.push(121,132,140);
    if(i===n-1||j===n-1||i>=30&&i<34&&j>=30&&j<34||j>=46&&j<=50&&i<22)continue;
    triangles.push(a,a+1,a+n,a+1,a+n+1,a+n);
  }
  const used=new Set(triangles),ids=new Map();
  const list=Array.from(used);
  list.forEach((i,k)=>ids.set(i,k));
  const compact=t=>list.flatMap(i=>t.slice(3*i,3*i+3));
  return {positions:Float32Array.from(compact(points)),colors:Uint8Array.from(compact(colors)),
    triangles:Uint16Array.from(triangles,i=>ids.get(i)),scale:1,center:[0,0,0],step};
}
function camera(mesh,x){
  const w=96,h=96,lens=[.78,.78];
  const map=Float32Array.from({length:w*h},(_,i)=>{
    const u=((i%w+.5)/w-.5)*2*lens[0],v=(.5-(Math.floor(i/w)+.5)/h)*2*lens[1];
    return 1.31*(1+.22*u-.12*v)/(1-.22*x)+.9;
  });
  const data=new Uint8Array(w*h*4);
  for(let i=0;i<data.length;i+=4)data.set([130,143,151,255],i);
  const view={pos:[x,0,1],right:[1,0,0],up:[0,1,0],lens};
  return calibrateView(mesh,{position:mesh.positions},view,{map,w,h},{width:w,height:h,data});
}

const inside=()=>true;
const views=mesh=>[camera(mesh,-.1),camera(mesh,.1)];

test('independent depth checks recover a bounded hole, retain the notch and preserve all original vertices',()=>{
  const mesh=panel(),fields=views(mesh);
  assert(fields.every(f=>f.checks>300&&f.p90<.01));
  const saved=structuredClone(mesh);
  const result=repairMesh(mesh,fields,inside);
  assert.deepEqual(mesh,saved);
  assert.equal(result.report.holes,1);
  assert(result.report.details>100);
  const {positions:p,triangles:t,origin}=result;
  assert.deepEqual(p.slice(0,mesh.positions.length),mesh.positions);
  const count=p.length/3;
  assert.equal(origin.length,count);
  assert.equal(new Set(t).size,count);
  assert.equal(origin.filter(v=>v===2).length,1);
  const edges=new Set();
  for(let i=0;i<t.length;i+=3){
    for(let j=0;j<3;j++){
      const a=t[i+j],b=t[i+(j+1)%3],key=a*count+b;
      assert(a<count&&a!==b&&!edges.has(key));edges.add(key);
      const [x,y,z]=p.subarray(a*3,a*3+3);
      assert(Math.abs(z-.22*x+.12*y)<.006);
      assert(!(x>.225&&x<.29&&y<-.18));
    }
  }
});

test('a shared depth bias cannot lift the patch off a measured plane',()=>{
  const mesh=panel();
  const fields=views(mesh).map(f=>({...f,depth:f.depth.map(d=>d*.985)}));
  const out=repairMesh(mesh,fields,inside);
  assert.equal(out.report.holes,1);
  const k=out.origin.indexOf(2)*3;
  const [x,y,z]=out.positions.subarray(k,k+3);
  assert(Math.abs(z-.22*x+.12*y)<1e-6);
});

test('the slope of a curved rim places the patch closer to the hidden surface than a flat fan',()=>{
  const mesh=panel(),fields=views(mesh),p=mesh.positions;
  for(let i=0;i<p.length;i+=3)p[i+2]-=.8*(p[i]**2+p[i+1]**2);
  const out=repairMesh(mesh,fields,inside);
  assert.equal(out.report.holes,1);
  const center=out.origin.indexOf(2),rim=[];
  for(let i=0;i<out.triangles.length;i+=3){
    if(out.triangles[i+2]===center)rim.push(p[3*out.triangles[i]+2]);
  }
  const chord=rim.reduce((sum,v)=>sum+v,0)/rim.length;
  const z=out.positions[3*center+2];
  assert(Math.abs(z)<Math.abs(chord)*.6);
  assert(Math.abs(z-chord)<=mesh.step*.08+1e-8);
});

test('reject unsupported repairs, repeated cameras, discontinuities and inconsistent colours',()=>{
  const mesh=panel(),[a,b]=views(mesh);
  const depth=new Float32Array(a.depth.length).fill(.1);
  const other={...b,image:{...b.image,data:new Uint8Array(b.image.data.length).fill(255)}};
  for(const fields of [[],[a],[a,a],[a,{...b,median:.09}],[a,{...b,p90:.18}],[a,{...b,depth}],[a,other],
    [a,{...b,anchors:new Float32Array(b.anchors.length).fill(.5)}],
    [a,{...b,anchors:new Float32Array(b.anchors.length).fill(2)}]]){
    const out=repairMesh(mesh,fields,inside);
    assert.equal(out.report.holes,0);
    assert.equal(out.report.details,0);
    assert.deepEqual(out.triangles,mesh.triangles);
    assert.deepEqual(out.positions,mesh.positions);
  }
});

test('a duplicate resource with a different pose cannot count as another photo',()=>{
  const a={pos:[.1,0,1],right:[1,0,0],up:[0,1,0],lens:[.78,.78],url:'one.jpg'};
  const b={...a,pos:[-.1,0,1]};
  assert.equal(chooseViews(panel(),[a,b],4,true).length,1);
  assert.equal(chooseViews(panel(),[a,{...b,url:'two.jpg'}],4,true).length,2);
});

test('authored cuts and masks win even for sub-voxel slits through a proposed patch',()=>{
  const mesh=panel(),fields=views(mesh);
  const volume={kind:'object',center:[0,0,0],size:[1,1,1],yaw:0};
  const allowed=meshBounds(mesh,{extent:[1,1,1]},{volume,clip:cloud.full,cuts:[[.5009,.48,0,.501,.52,1]]});
  assert.equal(repairMesh(mesh,fields,allowed).report.holes,0);
  assert.equal(repairMesh(mesh,fields,(x,y)=>x*x+y*y>.00001).report.holes,0);
});

test('a GLB after erasure keeps the per-vertex provenance, never the original images or highlight tint',async()=>{
  const mesh=panel(),out=repairMesh(mesh,views(mesh),inside);
  const trimmed=edit.trim(out,[[.15,.16,0,.08]]);
  assert(trimmed.positions.length<out.positions.length);
  assert.equal(trimmed.origin.length,trimmed.positions.length/3);
  const bytes=Buffer.from(await edit.objectGlb(trimmed,'Muestra','y').arrayBuffer());
  const end=20+bytes.readUInt32LE(12);
  const doc=JSON.parse(bytes.toString('utf8',20,end));
  assert.equal(doc.nodes[0].extras.neuralAssistance,true);
  assert.equal(doc.nodes[0].extras.observedVertices,0);
  assert(!doc.images&&!doc.textures);
  const id=doc.meshes[0].primitives[0].attributes._STWIN_ORIGIN;
  const accessor=doc.accessors[id];
  assert.equal(accessor.count,trimmed.origin.length);
  const marks=new Float32Array(bytes.buffer,bytes.byteOffset+end+8+doc.bufferViews[accessor.bufferView].byteOffset,accessor.count);
  assert.deepEqual(Array.from(marks),Array.from(trimmed.origin));
  assert.equal(marks.filter(v=>v===2).length,1);
  const erased=edit.trim(out,[[0,0,0,.06]]);
  assert(!erased.origin.includes(2));
});

test('only the opt-in survives package save, never model buffers, synthetic checks or credentials',async()=>{
  const mesh={detail:'fine',photos:false,neural:true,smooth:1,cleanup:true,erase:[]};
  const volume={label:'Prueba',kind:'object',support:18,views:2,yaw:0,center:[0,0,0],size:[1,1,1]};
  const pointCloud={asset:'scan',views:[],volumes:[{...volume,mesh:{...mesh,map:[1,2,3],report:{holes:30},url:'private'}}]};
  const entry={id:'scan',path:'scan.ply'};
  const pkg=await twin.open(await twin.pack(pointCloud,[],{imports:[entry],getURL:()=>'data:application/octet-stream,source'}));
  assert.deepEqual(pkg.restore([entry]).pointCloud.volumes[0].mesh,mesh);
  assert(!cloud.volume({...volume,mesh:{...mesh,neural:false}}).mesh.neural);
  assert.throws(()=>cloud.volume({...volume,mesh:{...mesh,neural:'yes'}}));
});
