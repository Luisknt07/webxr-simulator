import {measuredGrid} from './DenseDepth.mjs';

// Compare registered rays, not vertex counts. A dense result can add many
// points to a textured wall while losing an entire door jamb. These are
// relative differences to the previous pass, not a physical accuracy test.
const zoneOf=(x,y,w,h)=>Math.min(5,Math.floor(6*x/w))+6*Math.min(3,Math.floor(4*y/h));
const gridIndex=(target,source,x,y)=>{
  const factor=target.focal/source.focal;
  const u=Math.round(((x-source.width/2)*factor+target.width/2-4)/target.spacing);
  const v=Math.round(((y-source.height/2)*factor+target.height/2-4)/target.spacing);
  return u>=0&&v>=0&&u<target.cols&&v<target.rows?u+v*target.cols:-1;
};

function statistics(errors){
  errors.sort((a,b)=>a-b);
  const n=errors.length,quantile=p=>n?errors[Math.ceil(n*p)-1]:null;
  const tail=errors.slice(n-Math.ceil(n*.1));
  return {common:n,median:quantile(.5),p90:quantile(.9),max:quantile(1),
    worstTen:n?tail.reduce((s,v)=>s+v,0)/tail.length:null};
}
// A finer lattice rarely lands on the same silhouette pixel. Accept a
// directly measured sample only within the previous cell's footprint.
function edgePresent(prior,mesh,field,x,y,d){
  const ratio=mesh.focal/prior.focal;
  const u=((x-prior.width/2)*ratio+mesh.width/2-4)/mesh.spacing;
  const v=((y-prior.height/2)*ratio+mesh.height/2-4)/mesh.spacing;
  const r=Math.max(.5,.5*prior.spacing*ratio/mesh.spacing);
  for(let b=Math.max(0,Math.ceil(v-r));b<=Math.min(mesh.rows-1,v+r);b++)
    for(let a=Math.max(0,Math.ceil(u-r));a<=Math.min(mesh.cols-1,u+r);a++)
      if(Math.abs(d/field[b*mesh.cols+a]-1)<=.08)return true;
  return false;
}
export function compareDepth(prior,mesh){
  const field=measuredGrid(mesh),errors=[],cells=Array.from({length:24},()=>({
    errors:[],prior:0,newRays:0,edges:0,broken:0
  }));
  for(let y=0;y<prior.rows;y++)for(let x=0;x<prior.cols;x++){
    const k=y*prior.cols+x,d=prior.depth[k];
    if(!d)continue;
    const u=4+x*prior.spacing,v=4+y*prior.spacing;
    const cell=cells[zoneOf(u,v,prior.width,prior.height)];
    cell.prior++;
    const id=gridIndex(mesh,prior,u,v),value=field[id];
    const edge=j=>prior.depth[j]&&Math.abs(prior.depth[j]/d-1)>.12;
    if(x&&edge(k-1)||x+1<prior.cols&&edge(k+1)||edge(k-prior.cols)||edge(k+prior.cols)){
      cell.edges++;
      if(!edgePresent(prior,mesh,field,u,v,d))cell.broken++;
    }
    if(!value)continue;
    const error=Math.abs(d/value-1);
    errors.push(error);cell.errors.push(error);
  }
  for(let j=0;j<field.length;j++)if(field[j]){
    const x=4+j%mesh.cols*mesh.spacing,y=4+Math.floor(j/mesh.cols)*mesh.spacing;
    if(!prior.depth[gridIndex(prior,mesh,x,y)])cells[zoneOf(x,y,mesh.width,mesh.height)].newRays++;
  }
  const zones=cells.map(({errors,prior,newRays,edges,broken},id)=>{
    const s=statistics(errors);
    const reason=edges>=4&&broken>Math.max(2,edges*.35)?'borde':
      prior>=16&&s.common<prior*.5?'pérdida':
      s.common>=12&&(s.median>.025||s.p90>.065||s.worstTen>.12)?'profundidad':null;
    return {id,prior,newRays,edges,broken,...s,reason};
  });
  return {...statistics(errors),zones,newRays:zones.reduce((n,z)=>n+z.newRays,0),
    protected:zones.filter(z=>z.reason).map(z=>z.id)};
}


// A local rollback may copy a measurement only onto exactly the same ray.
// Other pyramid ratios must retain the entire previous reference instead.
// Restore one extra ring so the tessellation cannot cut a protected edge.
export function preserveRegions(prior,mesh,regions){
  const ratio=mesh.focal/prior.focal;
  if(!regions.length||regions.length>=12||Math.abs(prior.spacing*ratio-mesh.spacing)>1e-6)return;
  const x0=((4-mesh.width*.5)/ratio+prior.width*.5-4)/prior.spacing;
  const y0=((4-mesh.height*.5)/ratio+prior.height*.5-4)/prior.spacing;
  if(Math.abs(x0-Math.round(x0))>1e-6||Math.abs(y0-Math.round(y0))>1e-6)return;
  const surface=mesh.grid.slice(),evidence=measuredGrid(mesh);
  const kept=new Uint8Array(surface.length),blocked=new Set(regions);
  const oldSurface=prior.guidedGrid||prior.grid;
  for(let k=0;k<kept.length;k++){
    const x=k%mesh.cols,y=Math.floor(k/mesh.cols);
    const u=x+Math.round(x0),v=y+Math.round(y0);
    const sector=zoneOf(4+x*mesh.spacing,4+y*mesh.spacing,mesh.width,mesh.height);
    if(!blocked.has(sector))continue;
    for(let j=Math.max(0,y-1);j<=Math.min(mesh.rows-1,y+1);j++){
      for(let i=Math.max(0,x-1);i<=Math.min(mesh.cols-1,x+1);i++){
        const a=u+i-x,b=v+j-y,dest=i+mesh.cols*j;
        if(kept[dest])continue;
        kept[dest]=1;
        const src=a<0||b<0||a>=prior.cols||b>=prior.rows?-1:a+b*prior.cols;
        evidence[dest]=prior.depth[src]||0;
        surface[dest]=oldSurface[src]||0;
      }
    }
  }
  return {surface,evidence,kept};
}

// Insert at most one actual HQ sample inside each supported source triangle.
// The old perimeter stays bit-identical, so sector boundaries need no weld.
// New triangles in a previously empty cell require three measured vertices.
export function detailSector(base,fine,region){
  if(!Number.isInteger(region)||region<0||region>=24||base.detailPatch||!fine.observed)return;
  const {width:w,height:h,cols,rows,spacing,triangles:t}=base;
  const cells=new Int32Array(cols*rows).fill(-1),links=new Int32Array(t.length/3);
  const cell=(x,y)=>{
    const u=Math.floor((x-4)/spacing),v=Math.floor((y-4)/spacing);
    return u>=0&&u<cols-1&&v>=0&&v<rows-1?u+cols*v:-1;
  };
  for(let j=0;j<t.length;j+=3){
    let x=0,y=0;
    for(let q=j;q<j+3;q++){x+=base.uv[2*t[q]];y+=base.uv[2*t[q]+1];}
    const id=cell(x*w/3-.5,y*h/3-.5);
    if(id>=0){links[j/3]=cells[id];cells[id]=j/3;}
  }
  const chosen=new Int32Array(t.length/3).fill(-1),quality=new Float32Array(chosen.length);
  const empty=new Int32Array(fine.count).fill(-1);
  const factor=base.focal/fine.focal,depths=measuredGrid(fine);
  for(let i=0;i<fine.count;i++)if(fine.observed[i]){
    const x=(fine.uv[2*i]*fine.width-.5-fine.width/2)*factor+w/2;
    const y=(fine.uv[2*i+1]*fine.height-.5-fine.height/2)*factor+h/2;
    if(zoneOf(x,y,w,h)!==region)continue;
    const id=cell(x,y);
    if(id<0)continue;
    if(cells[id]<0){empty[i]=id;continue;}
    const u=(x-4)/spacing-id%cols,v=(y-4)/spacing-Math.floor(id/cols);
    const d=depths[gridIndex(fine,base,x,y)];
    for(let f=cells[id];f>=0;f=links[f]){
      const a=t[3*f],b=t[3*f+1],c=t[3*f+2];
      if(!base.observed[a]||!base.observed[b]||!base.observed[c])continue;
      let sum=0,inside=true;
      for(let j=0;j<3;j++){
        const q=t[3*f+j],X=base.uv[2*q]*w-.5,Y=base.uv[2*q+1]*h-.5;
        if(zoneOf(X,Y,w,h)!==region){inside=false;break;}
        const idx=gridIndex(base,base,X,Y);
        sum+=(idx-id);
      }
      if(!inside)continue;
      // A square of corners 0,1,W,W+1 is missing exactly one corner.
      const absent=2+2*cols-sum;
      const margin=absent===0?Math.min(u+v-1,1-u,1-v):
        absent===1?Math.min(v-u,u,1-v):
        absent===cols?Math.min(u-v,1-u,v):Math.min(1-u-v,u,v);
      if(margin<.09||margin<=quality[f])continue;
      const z=base.grid;
      if([id,id+1,id+cols,id+cols+1].some(k=>k!==id+absent&&Math.abs(z[k]/d-1)>.035))continue;
      chosen[f]=i;quality[f]=margin;
    }
  }
  const extra=[],ids=new Int32Array(fine.count).fill(-1);
  const take=i=>{
    if(ids[i]===-1){ids[i]=base.count+extra.length;extra.push(i);}
    return ids[i];
  };
  const faces=[];
  for(let j=0;j<t.length;j+=3){
    const a=t[j],b=t[j+1],c=t[j+2],i=chosen[j/3];
    if(i<0)faces.push(a,b,c);
    else{const k=take(i);faces.push(a,b,k,b,c,k,c,a,k);}
  }
  for(let j=0;j<fine.triangles.length;j+=3){
    const a=fine.triangles[j],b=fine.triangles[j+1],c=fine.triangles[j+2];
    if(empty[a]<0||empty[a]!==empty[b]||empty[a]!==empty[c])continue;
    faces.push(take(a),take(b),take(c));
  }
  if(extra.length<6||base.count+extra.length>65535)return;
  const patch={...base,triangles:Uint16Array.from(faces),count:base.count+extra.length,
    measured:base.measured+extra.length,detailPatch:{region,start:base.count,refs:fine.refs},
    refs:[...new Set([...base.refs,...fine.refs])]};
  for(const [key,n] of [['positions',3],['uv',2],['rgb',3],['observed',1]]){
    const buffer=patch[key]=new base[key].constructor(n*patch.count);
    buffer.set(base[key]);
    for(let i=0;i<extra.length;i++)for(let j=0;j<n;j++)buffer[(base.count+i)*n+j]=fine[key][n*extra[i]+j];
  }
  return patch;
}
