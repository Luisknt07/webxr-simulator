// Re-use the registered poses and coarse inverse depths. The worker gets
// only grids and camera parameters. It returns accepted replacements so a
// cancellation or a failed match can never overwrite the working scene.
import {relativeCamera,measuredGrid,depthField,checkDepth,projectSeeds} from './DenseDepth.mjs';
import {pyramid,reconstruct,surfaceFromDepth,triangulateGrid,gridTopology,colorsFor,toScene} from './ScanStructure.mjs';
import {extendSurface,gridColors} from './GuidedDepth.mjs';
import {compareDepth,detailSector,preserveRegions} from './SurfaceReview.mjs';
import {guardMaterial} from './SurfaceMaterials.mjs';
export {relativeCamera};

// Compare like with like during the high-resolution pass. Separate the
// appended estimates from the original search intervals and coverage.
function stereoPrior(m){
  const field={...depthField(m),refs:m.refs,alternate:m.alternate,grid:m.grid,
    coverage:m.coverage,points:m.observed.reduce((a,b)=>a+b,0)};
  if(!m.neural?.added)return field;
  field.guidedGrid=m.grid;
  field.guidedCoverage=m.coverage;
  field.coverage=m.neural.baseCoverage;
  field.grid=m.grid.slice();
  const end=m.detailPatch?.start??m.count;
  for(let k=end-m.neural.added;k<end;k++){
    const u=Math.round((m.uv[k*2]*m.width-4.5)/m.spacing);
    const v=Math.round((m.uv[k*2+1]*m.height-4.5)/m.spacing);
    field.grid[u+v*m.cols]=0;
  }
  return field;
}

export function refinementPlan(model,selection){
  return model.groups.map((group,i)=>({
    stations:model.registration[i].stations,
    selection,
    surfaces:group.map(m=>{
      const field=stereoPrior(m);
      if(m.detailPatch||m.refined||selection?.group===i&&selection.index===m.index)field.retained=m;
      else field.topology=gridTopology(m);
      return field;
    })
  }));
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
    const d=prior.depth[v*prior.cols+u];
    if(!d)continue;
    compared++;
    if(Math.abs(1+d*mesh.positions[3*i+2])<.065)consistent++;
  }
  return total>prior.points&&compared>=Math.min(total*.45,prior.points*.75)&&consistent>=compared*.85;
}

// Same registered camera, different pixel pitch. Sample the previous
// surface on the new rays only where the original footprint is continuous.
// These samples can retain a patch but cannot count towards the HQ gain.
export function preserveSurface(prior,mesh){
  const measured=measuredGrid(mesh),surface=measured.slice();
  resample(prior,mesh,prior.grid,surface);
  return surfaceFromDepth(mesh,measured,false,surface)||mesh;
}

function resample(prior,mesh,G,surface){
  const {width,height,focal,cols,rows,spacing}=mesh;
  for(let j=0;j<rows;j++)for(let i=0;i<cols;i++){
    const k=i+j*cols;
    if(surface[k])continue;
    const x=((4+i*spacing-width*.5)*prior.focal/focal+prior.width*.5-4)/prior.spacing;
    const y=((4+j*spacing-height*.5)*prior.focal/focal+prior.height*.5-4)/prior.spacing;
    const u=Math.floor(x),v=Math.floor(y);
    if(u<0||v<0||u+1>=prior.cols||v+1>=prior.rows)continue;
    const p=u+v*prior.cols;
    const a=G[p],b=G[p+1],c=G[p+prior.cols],d=G[p+prior.cols+1];
    if(!a||Math.max(a,b,c,d)>1.1*Math.min(a,b,c,d))continue;
    const l=a+(b-a)*(x-u),r=c+(d-c)*(x-u);
    surface[k]=l+(r-l)*(y-v);
  }
}

export async function refineSweep(plan,decode,report=()=>{},audit=[],materials){
  const changes=[],cache=new Map();
  const total=plan[0]?.selection?1:plan.reduce((n,g)=>n+g.surfaces.length,0);
  let attempted=0;
  for(const [group,{surfaces,stations,selection}] of plan.entries()){
    if(selection&&selection.group!==group)continue;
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
      if(selection&&index!==selection.index||prior.retained?.detailPatch||prior.retained?.refined)continue;
      const progress=preview=>report({stage:'refine',index,total,attempted,accepted:changes.length,preview});
      progress();
      attempted++;
      const ref=await get(index),{w,h}=ref.image;
      if(w*h<=width*height||refs.some(i=>!poses.has(i)))continue;
      const side=async i=>({...relativeCamera(transform,poses.get(i)),...await get(i)});
      const samples=[];
      for(let k=0;k<prior.grid.length;k+=3)if(prior.grid[k]>0)samples.push({d:prior.grid[k]});
      if(!samples.length)continue;
      const factor=prior.focal/Math.max(width,height);
      const guide=projectSeeds(surfaces,transform,index,w,h,Math.max(w,h)*factor,Math.max(2,Math.ceil(Math.sqrt(w*h/62500))));
      guide.prior=true;
      for(const pair of [[refs[0],refs[2]],prior.alternate]){
        if(!pair||pair.some(i=>!poses.has(i)))continue;
        const left=await side(pair[0]),right=await side(pair[1]);
        if([left,right].some(({image})=>image.w!==w||image.h!==h))continue;
        const dense=reconstruct(ref.image,{samples,prior,left,right,guide},factor,62500);
        if(!dense||dense.measured<=prior.points)continue;
        const mesh=preserveSurface(prior,dense);
        if(!supported(prior,mesh))continue;
        mesh.index=index;mesh.refs=[pair[0],index,pair[1]];mesh.refined=true;
        mesh.blended=fuseColors(mesh,ref,left,right);
        let aligned=toScene(mesh,transform);
        checkDepth(aligned,surfaces);
        if(aligned.measured<=prior.points||aligned.coverage<prior.coverage)continue;
        if(prior.guidedGrid){
          const grid=aligned.grid.slice();
          resample(prior,aligned,prior.guidedGrid,grid);
          const extended=extendSurface(aligned,{rgb:gridColors(aligned,ref.rgba)},grid);
          if(extended){
            extended.neural={baseCoverage:aligned.coverage,added:extended.count-aligned.count};
            aligned=extended;
          }
          if(aligned.coverage<prior.guidedCoverage*.97)continue;
        }
        aligned=guardMaterial(aligned,materials,stations);
        if(!aligned||aligned.measured<=prior.points||aligned.coverage<prior.coverage)continue;
        const stats=compareDepth(prior,aligned);
        const selected=selection?.region;
        const unsafe=selection?stats.zones[selected]?.reason||!stats.zones[selected]:stats.protected.length;
        audit.push({group,index,selected,...stats,accepted:false});
        if(unsafe){
          if(selection||prior.guidedGrid||aligned.neural)continue;
          const keep=preserveRegions(prior,aligned,stats.protected);
          if(!keep)continue;
          const guarded=triangulateGrid(aligned,keep.evidence,keep.surface);
          if(!guarded||guarded.measured<=prior.points||guarded.coverage<prior.coverage)continue;
          guarded.blended=fuseColors(guarded,ref,left,right);
          const candidate=guardMaterial({...toScene(guarded,transform),index,refs:aligned.refs,refined:true},materials,stations);
          if(!candidate||candidate.measured<=prior.points||candidate.coverage<prior.coverage)continue;
          const final=compareDepth(prior,candidate);
          if(final.protected.length)continue;
          aligned=candidate;
          audit.at(-1).retained=stats.protected;
          audit.at(-1).applied=final;
        }
        if(selection){
          aligned=detailSector(prior.retained,aligned,selected);
          if(!aligned)continue;
          aligned=guardMaterial(aligned,materials,stations);
          if(!aligned||aligned.measured<=prior.points)continue;
        }
        audit.at(-1).accepted=true;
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

export function refinedGeometry({surfaces},changes,group){
  const replacements=new Map(changes.filter(c=>c.group===group).map(c=>[c.slot,c.mesh]));
  return surfaces.map((field,slot)=>{
    if(replacements.has(slot))return replacements.get(slot);
    if(field.retained)return field.retained;
    const mesh=triangulateGrid(field,field.depth,(field.guidedGrid||field.grid).slice(),false,field.topology);
    if(!mesh)return;
    return {...toScene(mesh,field.transform),index:field.index,refs:field.refs,neural:!!field.guidedGrid};
  }).filter(Boolean);
}

export function replaceSurfaces(base,changes,fused,audit=[]){
  if(!changes.length)throw Error('El segundo análisis no encontró más detalle fiable. Se conserva el modelo anterior.');
  const groups=base.groups.map(group=>group.slice());
  const previous={surfaces:[],fused:base.fused,refined:base.refined,review:base.review};
  const updated=base.fused?.slice()||[];
  for(const {group,slot,mesh} of changes){
    const old=groups[group][slot];
    if(mesh.index!==old.index||!sameFrame(old.transform,mesh.transform))
      throw Error('Cambió el marco de la cámara. Se conserva el modelo anterior.');
    previous.surfaces.push({group,slot,mesh:old});
    groups[group][slot]=mesh;
    updated[group]=fused?.[group];
  }
  return {...base,groups,fused:updated,refined:(base.refined||0)+changes.length,review:audit,previous};
}

function sameFrame(a,b){
  return a&&b&&a.scale===b.scale&&a.offset.every((v,i)=>v===b.offset[i])&&
    a.basis.every((row,i)=>row.every((v,j)=>v===b.basis[i][j]));
}

export function restoreSurfaces(model){
  const {previous,...base}=model;
  if(!previous)throw Error('No hay un refinado anterior.');
  const groups=base.groups.map(group=>group.slice());
  for(const {group,slot,mesh} of previous.surfaces)groups[group][slot]=mesh;
  return {...base,groups,fused:previous.fused,refined:previous.refined,review:previous.review};
}
