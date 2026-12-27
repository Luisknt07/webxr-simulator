import test from 'node:test';
import assert from 'node:assert/strict';
import {calibrateView,repairMesh} from '../../packages/tools/editor/src/NeuralSurface.mjs';
import {borderSegments} from '../../packages/tools/editor/src/RoomSurface.mjs';
import {reconstruct,meshBounds} from '../../packages/tools/editor/src/ScanMesh.mjs';
import edit from '../../packages/tools/editor/src/ScanMeshControls.cjs';
import cloud from '../../packages/project-model/shared/point-cloud.cjs';
import twin from '../../packages/tools/editor/src/TwinPackage.cjs';

const basis={
  wall:([x,y,z])=>[x,y,z],
  floor:([x,y,z])=>[x,z,-y],
  ceiling:([x,y,z])=>[x,-z,y]
};
const plane=(x,y)=>.14*x-.07*y;
const open=()=>true;

// An inclined plane with a 30 x 22 cell hole and a notch to the outside.
// Keep a clean reference outside the hole. The two cameras observe it
// with different translations, photometric gain and unknown depth scale.
function scene(rotate=basis.wall){
  const points=[],t=[],ids=new Map(),step=1/72;
  function vertex(i,j){
    const id=i*73+j;
    if(!ids.has(id)){
      ids.set(id,points.length/3);
      const x=j*step-.5,y=i*step-.5;
      points.push(...rotate([x,y,plane(x,y)]));
    }
    return ids.get(id);
  }
  for(let i=0;i<72;i++)for(let j=0;j<72;j++){
    if(i>=25&&i<47&&j>=21&&j<51||i<14&&j>=31&&j<40)continue;
    const a=vertex(i,j),b=vertex(i,j+1),c=vertex(i+1,j),d=vertex(i+1,j+1);
    t.push(a,b,c,b,d,c);
  }
  const mesh={positions:Float32Array.from(points),colors:new Uint8Array(points.length).fill(130),
    triangles:Uint16Array.from(t),scale:1,center:[0,0,0],step};
  const fields=[-.1,.1].map(x=>{
    const w=120,h=120,lens=[.75,.75],data=new Uint8Array(w*h*4);
    const map=Float32Array.from({length:w*h},(_,i)=>{
      const u=((i%w+.5)/w-.5)*1.5,v=(.5-(Math.floor(i/w)+.5)/h)*1.5;
      data.set([132+x*20,129,131,255],4*i);
      return (1.3+x)*(1+.14*u-.07*v)/(1-.14*x)+.8;
    });
    const view={pos:rotate([x,0,1]),right:rotate([1,0,0]),up:rotate([0,1,0]),lens};
    return calibrateView(mesh,{position:mesh.positions},view,{map,w,h},{width:w,height:h,data});
  });
  return {mesh,fields,path:fields.map(f=>f.eye)};
}

for(const [name,rotate] of Object.entries(basis))test('room recovers an extended '+name+' without closing the outside notch',()=>{
  const {mesh,fields,path}=scene(rotate);
  assert.equal(repairMesh(mesh,fields,open).report.holes,0);
  const out=repairMesh(mesh,fields,open,true,path);
  assert.equal(out.report.holes,1);
  assert.equal(out.report.room[name],1);
  const {positions:p,triangles:t,origin}=out;
  assert.deepEqual(p.slice(0,mesh.positions.length),mesh.positions);
  assert(origin.filter(k=>k===2).length>100);
  const used=new Set(),edges=new Set(),n=p.length/3;
  let area=0;
  for(let i=0;i<t.length;i+=3){
    const a=t[i],b=t[i+1],c=t[i+2];
    for(const [u,v] of [[a,b],[b,c],[c,a]]){
      assert(u<n&&u!==v&&!edges.has(u*n+v));edges.add(u*n+v);used.add(u);
    }
    const [x,y,z]=[a,b,c].map(k=>p.subarray(k*3,k*3+3));
    const [u,v,w]=x.map((q,k)=>q-y[k]),[l,m,r]=z.map((q,k)=>q-y[k]);
    const size=Math.hypot(v*r-w*m,w*l-u*r,u*m-v*l)*.5;
    assert(size>1e-11);
    area+=size;
  }
  assert.equal(used.size,n);
  const expected=(1-9*14*mesh.step**2)*Math.hypot(1,.14,.07);
  assert(Math.abs(area-expected)<1e-5);
  for(let i=0;i<n;i++)if(origin[i]===2){
    const [x,y,z]=p.subarray(i*3,i*3+3);
    const [a,b,c]=name==='wall'?[x,y,z]:name==='floor'?[x,-z,y]:[x,z,-y];
    assert(Math.abs(c-plane(a,b))<1e-6);
    assert(Math.abs(a)<=15*mesh.step+.00001&&Math.abs(b)<=11*mesh.step+.00001);
  }
});

test('an extra view through a window, a camera crossing and a narrow manual cut each veto the entire patch',()=>{
  const {mesh,fields,path}=scene();
  const a=fields[0],anchors=a.anchors.slice();
  for(let y=56;y<64;y++)for(let x=64;x<72;x++)anchors[y*a.w+x]=.5;
  const third={...a,anchors};
  assert.equal(repairMesh(mesh,[...fields,third],open,true,path).report.holes,0);
  assert.equal(repairMesh(mesh,fields,open,true,[[0,0,1],[0,0,-1]]).report.holes,0);
  const volume={center:[0,0,0],size:[1,1,1],yaw:0};
  const inside=meshBounds(mesh,{extent:[1,1,1]},{volume,clip:cloud.full,cuts:[[.501,.46,0,.5011,.51,1]]});
  assert.equal(repairMesh(mesh,fields,inside,true,path).report.holes,0);
  assert.equal(repairMesh(mesh,[a,a],open,true,path).report.holes,0);
});

test('a companion GLB keeps the original scan frame after clipping and brushing',async()=>{
  const {mesh,fields,path}=scene();
  const enhanced=repairMesh(mesh,fields,open,true,path);
  const copy=edit.trim({...enhanced,center:[.12,-.07,.2],scale:.71},[[.12,-.07,.2,.04]]);
  const reference={span:24.5,center:[12,5,-9]};
  const bytes=Buffer.from(await edit.objectGlb(copy,'Entorno','y',reference).arrayBuffer());
  const end=20+bytes.readUInt32LE(12),doc=JSON.parse(bytes.toString('utf8',20,end));
  const prim=doc.meshes[0].primitives[0];
  const position=doc.accessors[prim.attributes.POSITION];
  assert.equal(position.count,copy.positions.length/3);
  assert.equal(doc.accessors[prim.attributes._STWIN_ORIGIN].count,position.count);
  assert(!doc.images&&!doc.textures);
  const data=new Float32Array(bytes.buffer,bytes.byteOffset+end+8+doc.bufferViews[position.bufferView].byteOffset,position.count*3);
  for(let i=0;i<data.length;i++){
    assert(Math.abs((data[i]-reference.center[i%3])/reference.span-(copy.center[i%3]+copy.positions[i]*copy.scale))<1e-6);
  }
});

test('room settings survive reimport without object proposals and do not certify estimated surfaces',async()=>{
  const roomMesh={detail:'fine',smooth:1,cleanup:true,neural:true,erase:[[0,0,0,.02]]};
  const pc=cloud.normalize({asset:'ply',surface:'model',up:'y',roomMesh:{...roomMesh,raw:'secret'},views:[]});
  const entries=[{id:'ply',path:'room.ply'},{id:'model',path:'room.glb'}];
  const pkg=await twin.open(await twin.pack(pc,[],{imports:entries,getURL:()=> 'data:application/octet-stream,source'}));
  const saved=pkg.restore(entries).pointCloud;
  assert.deepEqual(saved.roomMesh,roomMesh);
  assert(!saved.volumes);
  assert.equal(saved.surface,'model');
  const record={...pc,survey:{geometry:true,result:'passed',asset:'ply'}};
  cloud.reviewGeometry(record);
  assert.equal(record.survey.result,'changed');
  assert.throws(()=>cloud.normalize({...pc,roomMesh:{...roomMesh,neural:1}}));
  assert.throws(()=>cloud.normalize({...pc,roomMesh:{...roomMesh,erase:[[0,0,0,-1]]}}));
  assert(!('roomMesh' in cloud.normalize({asset:'old'})));
});

// Full path from an unorganised XYZ cloud. The analytic cameras see a
// back wall, a floor and a ceiling without the missing wall samples.
test('a room-scale reconstruction bridges a wide gap from point samples without a brightness lattice',()=>{
  const step=1/128,p=[],col=[],eye=[[0,0,.34],[.11,-.02,.32],[-.1,.05,.29]];
  for(let j=0;j<=128;j++)for(let i=0;i<=128;i++){
    const x=i*step-.5,y=j*step-.5;
    if(Math.abs(x)>.13||Math.abs(y)>.11){p.push(x,y,-.44);col.push(160,160,160);}
    p.push(x,-.5,y);col.push(81,81,81);
    p.push(x,.5,y);col.push(122,122,122);
  }
  const raw={min:[-.5,-.5,-.5],span:1,extent:[1,1,1],count:p.length/3,position:new Float32Array(p),color:new Uint8Array(col)};
  const state={volume:{center:[0,0,0],size:[1.001,1.001,1.001],yaw:0,kind:"room",mesh:{smooth:1,detail:"fine",cleanup:true}},clip:cloud.full,cuts:[]};
  const mesh=reconstruct(raw,raw,state,eye);
  const fields=eye.map(pos=>{
    const w=192,h=192,lens=[.87,.87],data=new Uint8Array(w*h*4);
    const map=Float32Array.from({length:w*h},(_,i)=>{
      const v=(.5-(Math.floor(i/w)+.5)/h)*2*lens[1];
      const distance=(v<0?-.5-pos[1]:.5-pos[1])/v;
      const surface=distance<pos[2]+.44?(v<0?81:122):160;
      const value=surface+23;
      data.set([value,value,value,255],i*4);
      return 1.6/Math.min(pos[2]+.44,distance)+.3;
    });
    return calibrateView(mesh,raw,{pos,lens,right:[1,0,0],up:[0,1,0]},{map,w,h},{width:w,height:h,data});
  });
  const out=repairMesh(mesh,fields,meshBounds(mesh,raw,state),true,eye);

  assert.equal(out.report.room.wall,1);
  assert(out.report.room.area>.05);
  assert(borderSegments(out).length<borderSegments(mesh).length);
  let center=0;
  for(let i=0;i<out.origin.length;i++){
    const [x,y,z]=out.positions.subarray(3*i,3*i+3);
    if(Math.abs(x)<.06&&Math.abs(y)<.06){
      assert.equal(out.origin[i],2);
      assert(Math.abs(z+.44)<.0001);
      center++;
    }
    if(out.origin[i]===1&&Math.abs(y)<.35)assert(Math.abs(out.colors[3*i]-160)<1);
  }
  assert(center>=100);
});
