// Deterministic stress test of the material gate, not camera calibration.
// A front wall at Z=2 contains a panel with a known perimeter. We inject
// a second depth layer (or unsupported infill) upstream of that gate.
// The ground truth comes from analytic rays, never the editor's mask.
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import {identity,triangulateGrid,toScene} from '../../packages/scene-capture/ScanStructure.mjs';
import {side,cells,kinds,inspectMaterial,reviewMaterials} from '../../packages/scene-capture/SurfaceMaterials.mjs';

const width=256,height=256,focal=256,cols=62,rows=62,spacing=4;
export const edgeTolerance=4.1;
const inside=(x,y)=>x>=-48&&x<48&&y>=-64&&y<64;
const pattern=(x,y,seed)=>{
  let v=Math.imul(x+seed,73856093)^Math.imul(y+seed,19349663);
  v=Math.imul(v^(v>>>13),1274126177);
  return 75+((v^(v>>>16))&95);
};
const object=(x,y)=>Math.abs(x-27)<6&&Math.abs(y-27)<8;
const ids=[1,2,3,4,5,6];

export function fixture(kind,light=0,reserved=false){
  const seed=reserved?131:37,move=reserved?[-32,-24,24,32]:[-16,-8,8,16];
  const input=[],marks=[],meshes=[];
  for(const [index,dx] of move.entries()){
    const data=new Uint8ClampedArray(width*height*4);
    const gain=light?[.76,1.15,.94,1.12][index]:1;
    for(let y=0;y<height;y++)for(let x=0;x<width;x++){
      const u=x-128+dx,v=y-128;
      let value=pattern(u,v,seed);
      if(inside(u,v)){
        if(kind===1||kind===2){
          // The rear texture and reflected doorway move with apparent
          // depth, even though the frame moves with the nearer wall.
          const a=Math.floor(u-dx*.44);
          value=kind===2&&Math.abs(a)<20&&v>-38?53:pattern(a,v,seed+1);
        }
        if(kind===3)value=108;
        if(kind===4)value=object(u,v)?69:180;
        if(kind===6)value=(u&7)<4?58:184;
        if(kind===5&&light&&index===2&&u<13)value*=.48;
      }
      let tone=Math.round(value*gain);
      if(kind===3&&inside(u,v)&&Math.abs(u-(index*24-36))<10)tone=255;
      const j=4*(y*width+x);
      data[j]=data[j+1]=data[j+2]=tone;data[j+3]=255;
    }
    const grid=new Float32Array(cols*rows),depth=new Float32Array(cols*rows);
    for(let j=0;j<rows;j++)for(let i=0;i<cols;i++){
      const x=i*spacing+4-128+dx,y=j*spacing+4-128,k=j*cols+i;
      const phantom=inside(x,y)&&[1,2,6].includes(kind);
      grid[k]=phantom?1/3.6:.5;
      const flat=kind===4&&inside(x,y)&&Math.abs(x)<38&&Math.abs(y)<48&&!object(x,y);
      if(!flat)depth[k]=grid[k];
    }
    const transform={offset:[dx/128,0,0],basis:identity(),scale:1};
    const mesh=triangulateGrid({width,height,focal,cols,rows,spacing},depth,grid);
    meshes.push({...toScene(mesh,transform),index,refs:[(index+3)%4,index,(index+1)%4]});
    input.push({width,height,data});
    // Explicit author annotation of the panel, intentionally separate from
    // the blind run. Protect the electrical outlet and the surrounding frame.
    const brush=new Uint8Array(cells);
    if([1,2,6].includes(kind))for(let y=8;y<24;y++)
      brush.fill(kind,y*side+10-dx/8,y*side+22-dx/8);
    marks.push(brush.join(''));
  }
  return {input,meshes,marks,move};
}

export function runCase(kind,light,reserved){
  const {input,meshes,marks,move}=fixture(kind,light,reserved);
  const run=manual=>reviewMaterials({groups:[meshes],registration:[{stations:meshes}]},
    input.map((f,i)=>inspectMaterial(f,manual?marks[i]:undefined)));
  const auto=run(false),edited=run(true);
  const digest=createHash('sha256');
  for(const image of input)digest.update(image.data);
  const expectedVoid=[1,2,6].includes(kind);
  function evaluate(group,atlas){
    let omissions=0,falsePositive=0,positive=0,negative=0,ambiguous=0,suggested=0,outside=0;
    let phantom=0,missing=0,estimated=0,observed=0,obstructions=0;
    const errors=[],edges=[];
    for(const [i,dx] of move.entries()){
      const page=atlas?.[i];
      if(page)for(let k=0;k<cells;k++){
        const isPanel=inside((k%side)*8+4-128+dx,(k/side|0)*8+4-128);
        const hit=page.kind[k]===kind;
        if(!page.kind[k]||page.kind[k]===7)ambiguous++;
        if(isPanel){
          positive++;if(!hit)omissions++;
          if(page.panels?.[k])suggested++;
        }else{
          // The entire surrounding wall has a matte finish.
          negative++;if(kind!==5&&hit)falsePositive++;
          if(page.panels?.[k])outside++;
        }
      }
      const m=group.find(g=>g.index===i),vertices=new Set();
      for(let j=0;j<(m?.count||0);j++){
        const x=Math.round(m.uv[2*j]*width-.5),y=Math.round(m.uv[2*j+1]*height-.5);
        vertices.add(x+y*width);
        if(inside(x-128+dx,y-128)&&expectedVoid){
          if(m.observed[j])phantom++;
          if(kind===2)obstructions++;
          continue;
        }
        if(m.observed[j]){
          observed++;
          errors.push(Math.abs(2+m.positions[3*j+2]));
        }else estimated++;
      }
      for(let j=0;j<rows;j++){
        const y=4+j*spacing,v=y-128;
        let lo=-Infinity,hi=Infinity;
        for(let k=0;k<cols;k++){
          const x=4+k*spacing,u=x-128+dx;
          if(!vertices.has(x+y*width)){
            if(!inside(u,v)||!expectedVoid)missing++;
            continue;
          }
          if(u<0)lo=Math.max(lo,u);else hi=Math.min(hi,u);
        }
        if(expectedVoid&&v>=-56&&v<56)edges.push(Math.max(Math.abs(lo+48),Math.abs(hi-48)));
      }
    }
    errors.sort((a,b)=>a-b);
    return {positive,negative,omissions,falsePositive,ambiguous,suggested,outside,phantom,obstructions,observed,estimated,missing,
      edge:edges.length?Math.max(...edges):null,median:errors[errors.length>>1],p90:errors[Math.floor(.9*errors.length)],max:errors.at(-1)};
  }
  return {material:kinds[kind],kind,light,reserved,hash:digest.digest('hex'),cameras:move.length,annotated:expectedVoid,
    before:evaluate(meshes),automatic:evaluate(auto.groups[0],auto.materials),corrected:evaluate(edited.groups[0],edited.materials)};
}

export function materialBench(){
  return {version:1,synthetic:true,edgeTolerance,rows:ids.flatMap(id=>[false,true].flatMap(r=>[0,1].map(l=>runCase(id,l,r))))};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)console.log(JSON.stringify(materialBench(),null,2));
