// Re-use the registered poses and coarse inverse depths. The worker gets
// only grids and camera parameters. It returns accepted replacements so a
// cancellation or a failed match can never overwrite the working scene.
import {pyramid,reconstruct,colorsFor,toScene} from './ScanStructure.mjs';

export function refinementPlan(model){
  return model.groups.map((group,i)=>({
    stations:model.registration[i].stations,
    surfaces:group.map(({width,height,focal,index,refs,alternate,grid,cols,rows,spacing,coverage,observed,transform})=>
      ({width,height,focal,index,refs,alternate,grid,cols,rows,spacing,coverage,transform,
        points:observed.reduce((a,b)=>a+b,0)}))
  }));
}

// Scene cameras have Y up and look down -Z. Convert both axes and express
// the translation in the reference camera's depth unit.
export function relativeCamera(a,b){
  const signs=[1,-1,-1];
  const R=signs.map((s,i)=>signs.map((v,j)=>s*v*signs.reduce((sum,_,k)=>
    sum+b.basis[k][i]*a.basis[k][j],0)));
  const t=signs.map((s,i)=>s*signs.reduce((sum,_,k)=>
    sum+b.basis[k][i]*(a.offset[k]-b.offset[k]),0)/a.scale);
  return {R,t};
}

const linear=Float32Array.from({length:256},(_,i)=>i<=10?i/3294.6:((i/255+.055)/1.055)**2.4);
const srgb=v=>Math.round(255*(v<=.0031308?12.92*v:1.055*v**(1/2.4)-.055));

// Reproject into both supporting photos. Subpixel bilinear samples have
// to agree on local contrast AND colour. Keep the reference at occlusions.
function sample(view,x,y,z,f,ref,k,out){
  const {image:{w,h,gray},rgba,R,t}=view;
  const d=R[2][0]*x+R[2][1]*y+R[2][2]*z+t[2];
  if(d<=.01)return false;
  const a=w/2+f*(R[0][0]*x+R[0][1]*y+R[0][2]*z+t[0])/d;
  const b=h/2+f*(R[1][0]*x+R[1][1]*y+R[1][2]*z+t[1])/d;
  if(!(a>=1&&a<w-2&&b>=1&&b<h-2))return false;
  const u=Math.floor(a),v=Math.floor(b),sx=a-u,sy=b-v,p=u+v*w;
  const A=(1-sx)*(1-sy),B=sx*(1-sy),C=(1-sx)*sy,D=sx*sy;
  let l=0,r=0,ll=0,rr=0,lr=0;
  for(let j=-1;j<=1;j++)for(let i=-1;i<=1;i++){
    const shift=j*w+i,q=p+shift;
    const m=ref[k+shift],n=A*gray[q]+B*gray[q+1]+C*gray[q+w]+D*gray[q+w+1];
    l+=m;r+=n;ll+=m*m;rr+=n*n;lr+=m*n;
  }
  const va=ll-l*l/9,vb=rr-r*r/9;
  if(va<32||vb<32||lr-l*r/9<.74*Math.sqrt(va*vb)||Math.abs(l-r)>9*40)return false;
  for(let c=0;c<3;c++){
    const q=4*p+c;
    out[c]=Math.round(A*rgba[q]+B*rgba[q+4]+C*rgba[q+4*w]+D*rgba[q+4*w+4]);
  }
  return true;
}

export function fuseColors(mesh,ref,left,right){
  const rgb=mesh.rgb=colorsFor(mesh,ref.rgba);
  const a=[0,0,0],b=[0,0,0],p=mesh.positions;
  let blended=0;
  for(let i=0;i<mesh.count;i++){
    if(!mesh.observed[i])continue;
    const q=3*i,k=Math.floor(mesh.uv[2*i]*mesh.width)+mesh.width*Math.floor(mesh.uv[2*i+1]*mesh.height);
    const x=p[q],y=-p[q+1],z=-p[q+2];
    if(!sample(left,x,y,z,mesh.focal,ref.image.gray,k,a)||
       !sample(right,x,y,z,mesh.focal,ref.image.gray,k,b))continue;
    let delta=0,disagreement=0;
    for(let j=0;j<3;j++){
      delta=Math.max(delta,Math.abs(a[j]-rgb[q+j]),Math.abs(b[j]-rgb[q+j]));
      disagreement=Math.max(disagreement,Math.abs(a[j]-b[j]));
    }
    if(delta>38||disagreement>24)continue;
    // Lower the weight of saturated samples. This is exposure fusion on
    // decoded SDR pixels. No radiance is invented beyond the camera range.
    const weight=v=>Math.min(1,(v+2)/20,(257-v)/20);
    for(let j=0;j<3;j++){
      const c=rgb[q+j],wc=3*weight(c),wa=weight(a[j]),wb=weight(b[j]);
      rgb[q+j]=srgb((wc*linear[c]+wa*linear[a[j]]+wb*linear[b[j]])/(wc+wa+wb));
    }
    blended++;
  }
  return blended;
}

function supported(prior,mesh){
  if(!mesh||mesh.coverage<prior.coverage*.90||mesh.count>=65536)return false;
  let total=0,consistent=0,compared=0;
  for(let i=0;i<mesh.count;i++){
    if(!mesh.observed[i])continue;
    total++;
    const u=Math.round((mesh.uv[2*i]*prior.width-4.5)/prior.spacing);
    const v=Math.round((mesh.uv[2*i+1]*prior.height-4.5)/prior.spacing);
    if(u<0||v<0||u>=prior.cols||v>=prior.rows)continue;
    const d=prior.grid[v*prior.cols+u];
    if(!d)continue;
    compared++;
    if(Math.abs(1+d*mesh.positions[3*i+2])<.09)consistent++;
  }
  return total>prior.points&&compared>=total*.45&&consistent>=compared*.83;
}

export async function refineSweep(plan,decode,report=()=>{}){
  const changes=[],cache=new Map();
  const total=plan.reduce((n,g)=>n+g.surfaces.length,0);
  let attempted=0;
  for(const [group,{surfaces,stations}] of plan.entries()){
    const poses=new Map(stations.map(s=>[s.index,s.transform]));
    cache.clear();
    async function get(index){
      if(!cache.has(index)){
        if(cache.size>=3)cache.delete(cache.keys().next().value);
        const source=await decode(index);
        cache.set(index,{image:pyramid(source)[0],rgba:source.data});
      }
      return cache.get(index);
    }
    for(const [slot,prior] of surfaces.entries()){
      const {index,transform,refs,width,height}=prior;
      const progress=preview=>report({stage:'refine',index,total,attempted,accepted:changes.length,preview});
      progress();
      attempted++;
      const ref=await get(index),{w,h}=ref.image;
      if(w*h<=width*height||refs.some(i=>!poses.has(i)))continue;
      const side=async i=>({...relativeCamera(transform,poses.get(i)),...await get(i)});
      const samples=[];
      for(let k=0;k<prior.grid.length;k+=3)if(prior.grid[k]>0)samples.push({d:prior.grid[k]});
      if(!samples.length)continue;
      for(const pair of [[refs[0],refs[2]],prior.alternate]){
        if(!pair||pair.some(i=>!poses.has(i)))continue;
        const left=await side(pair[0]),right=await side(pair[1]);
        if([left,right].some(({image})=>image.w!==w||image.h!==h))continue;
        const mesh=reconstruct(ref.image,{samples,prior,left,right},prior.focal/Math.max(width,height),62500);
        if(!supported(prior,mesh))continue;
        mesh.index=index;mesh.refs=[pair[0],index,pair[1]];mesh.refined=true;
        mesh.blended=fuseColors(mesh,ref,left,right);
        const aligned=toScene(mesh,transform);
        changes.push({group,slot,mesh:aligned});
        if(group===0)progress(samplePreview(aligned));
        break;
      }
    }
  }
  return changes;
}

export function samplePreview(mesh){
  const step=Math.max(1,Math.ceil(mesh.count/1800)),positions=[],rgb=[];
  for(let i=0;i<mesh.count;i+=step)if(mesh.observed[i]){
    for(let j=0;j<3;j++){
      positions.push(mesh.positions[3*i+j]);rgb.push(mesh.rgb[3*i+j]);
    }
  }
  return {positions:Float32Array.from(positions),rgb:Uint8Array.from(rgb)};
}

export function replaceSurfaces(base,changes){
  if(!changes.length)throw Error('El segundo análisis no encontró más detalle fiable. Se conserva el modelo anterior.');
  const groups=base.groups.map(group=>group.slice());
  for(const {group,slot,mesh} of changes)groups[group][slot]=mesh;
  return {...base,groups,refined:changes.length};
}
