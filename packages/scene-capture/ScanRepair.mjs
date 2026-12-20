import {previewDepth} from './PreviewDepth.mjs';
import {packWindow} from './ScanRoutes.mjs';
import {liveSurface,refineSurface} from './ScanStructure.mjs';

const dimensions={positions:3,rgb:3,observed:1,uv:2};

export function sector(u,v){
  return Math.min(5,Math.max(0,Math.floor(u*6)))+6*Math.min(3,Math.max(0,Math.floor(v*4)));
}
export function sparseSector(part){
  const tiles=part?.tiles;
  if(!tiles?.length)return;
  const median=[...tiles].sort((a,b)=>a-b)[12];
  const index=tiles.indexOf(Math.min(...tiles));
  if(tiles[index]<Math.max(3,.2*median))return index;
}
export function undoRepair(part){
  if(!part.patch)return part;
  const {patch,...base}=part;
  base.count=patch.count;base.tiles=patch.tiles;
  for(const [key,size] of Object.entries(dimensions))base[key]=base[key].slice(0,patch.count*size);
  base.triangles=base.triangles.slice(0,patch.faces);
  return base;
}

// Both solves share the same central exposure. Estimate a single relative
// scale from measured depths on distributed common rays, excluding all
// interpolated vertices. Never align two images by stretching a texture.
export function extendSector(source,detail,region,support){
  const base=undoRepair(source);
  if(!detail||!base.uv||!base.observed||base.focal!==detail.focal||
    base.height!==detail.height||base.width!==detail.width||!Number.isInteger(region)||region<0||region>=24)return;
  const {width:w,height:h,spacing,cols,rows}=base;
  const depth=new Float32Array(cols*rows),present=new Uint8Array(w*h);
  const pixel=(u,v)=>Math.floor(u*w)+w*Math.floor(v*h);
  const offset=base.lateral?5.5:4.5;
  const grid=(u,v)=>Math.round((u*w-offset)/spacing)+cols*Math.round((v*h-offset)/spacing);
  for(let i=0;i<base.count;i++)if(base.observed[i]){
    const u=base.uv[i*2],v=base.uv[i*2+1];
    depth[grid(u,v)]=-base.positions[3*i+2];present[pixel(u,v)]=1;
  }
  const ratios=[],seen=new Set();
  for(let i=0;i<detail.count;i++)if(detail.observed[i]){
    const u=detail.uv[2*i],v=detail.uv[2*i+1],z=depth[grid(u,v)];
    if(!z)continue;
    ratios.push(z/-detail.positions[i*3+2]);seen.add(sector(u,v));
  }
  if(ratios.length<40||seen.size<3)return;
  const scale=ratios.sort((a,b)=>a-b)[ratios.length>>1];
  if(!(scale>.3&&scale<3)||ratios.filter(x=>Math.abs(x/scale-1)<.1).length<.65*ratios.length)return;
  const add=[],index=new Int32Array(detail.count).fill(-1);
  for(let i=0;i<detail.count;i++){
    if(!detail.observed[i])continue;
    const u=detail.uv[i*2],v=detail.uv[i*2+1];
    if(sector(u,v)!==region||present[pixel(u,v)])continue;
    const prior=depth[grid(u,v)];
    if(prior&&Math.abs(-detail.positions[3*i+2]*scale/prior-1)>.09)continue;
    index[i]=base.count+add.length;
    add.push(i);
  }
  if(add.length<6||base.count+add.length>65535)return;
  const result={...base,count:base.count+add.length,tiles:base.tiles.slice(),
    patch:{support,region,count:base.count,tiles:base.tiles,faces:base.triangles.length}};
  result.tiles[region]+=add.length;
  for(const [key,size] of Object.entries(dimensions)){
    const buffer=result[key]=new base[key].constructor(result.count*size);
    buffer.set(base[key]);
    for(let i=0;i<add.length;i++)for(let j=0;j<size;j++){
      buffer[(base.count+i)*size+j]=detail[key][size*add[i]+j]*(key==='positions'?scale:1);
    }
  }
  const extra=[];
  for(let i=0;i<detail.triangles.length;i+=3){
    const a=index[detail.triangles[i]],b=index[detail.triangles[i+1]],c=index[detail.triangles[i+2]];
    if(a>=0&&b>=0&&c>=0)extra.push(a,b,c);
  }
  result.triangles=new Uint16Array(base.triangles.length+extra.length);
  result.triangles.set(base.triangles);result.triangles.set(extra,base.triangles.length);
  return result;
}

export async function refineSector({base,region,photos,middle}){
  let best;
  for(const [l,r] of [[1,1],[2,1],[1,2],[2,2]]){
    const a=photos[middle-l],b=photos[middle+r];
    if(!a||!b)continue;
    const frames=[a.small,photos[middle].small,b.small];
    let data;
    if(base.lateral){
      try{data=packWindow(await previewDepth(frames,new AbortController().signal,undefined,true));}
      catch{continue;}
    }else data=l===1&&r===1?refineSurface(frames,base,48000):liveSurface(frames,48000);
    const patch=extendSector(base,data,region,[a.id,b.id]);
    if(patch&&(!best||patch.count>best.count))best=patch;
  }
  return best;
}
