// The same normalized grid is used by the capture worker, touch editor and
// route archive. A classification describes risk, never a range reading.
export const side=32, cells=side*side;
export const kinds=['Automático','Vidrio','Espejo','Metal o brillo','Pared lisa','Mate','Patrón repetido','Incierto','Marco o borde'];
export const advice=[
  'Toma otra vista lateral que incluya dos esquinas reconocibles.',
  'Incluye el marco y una vista oblicua desde cada lado. El fondo visible no mide el vidrio.',
  'Marca el interior del espejo también en las vistas laterales. Conserva el marco y los bordes reales.',
  'Cambia el ángulo y usa luz difusa. Incluye un borde fijo fuera del brillo.',
  'Encuadra los dos extremos y una esquina. Si está permitido, añade referencias temporales y desplázate lateralmente.',
  'Comprueba la textura desde otra posición. El color no certifica la distancia.',
  'Incluye el final del patrón o un rasgo único para evitar unir dos elementos iguales.',
  'Repite desde un lado con iluminación estable. Si persiste la duda, comprueba con un sensor de profundidad.',
  'Conserva el contorno en dos vistas oblicuas. La marca no crea geometría.'
];
export const cellAt=(u,v)=>u>=0&&u<1&&v>=0&&v<1?(u*side|0)+side*(v*side|0):-1;
export const validMask=s=>typeof s==='string'&&s.length===cells&&/^[0-8]+$/.test(s);
export const exclude=k=>k===1||k===2||k===3||k===6||k===7;
export function packMasks(originals,masks,working){
  const out=[];
  for(const [i,id] of originals.entries()){
    const mark=masks?.[id];
    if(validMask(mark)&&/[1-8]/.test(mark))out.push([i,mark]);
  }
  if(!out.length&&!(working?.length&&working.length<originals.length))return;
  const record={version:1,side,views:out};
  // A long sweep may have been thinned differently from a fresh import.
  // Preserve the camera selection used when these masks were authored.
  if(working?.length&&working.length<originals.length){
    const ids=new Set(working);
    record.working=originals.flatMap((id,i)=>ids.has(id)?[i]:[]);
  }
  return record;
}
export function unpackMasks(originals,record){
  if(!record)return {};
  const invalid=()=>{throw Error('El índice de materiales del ZIP no es compatible. Conserva los originales.');};
  if(record.version!==1||record.side!==side||!Array.isArray(record.views)||record.views.length>originals.length)invalid();
  const out={};
  for(const row of record.views){
    if(!Array.isArray(row)||row.length!==2)invalid();
    const [index,mask]=row;
    if(!Number.isInteger(index)||index<0||index>=originals.length||!validMask(mask)||Object.hasOwn(out,originals[index]))invalid();
    out[originals[index]]=mask;
  }
  return out;
}

// A repeated edge must match after *two* translations, with substantially
// different values in between. Uniform paint is not a repeated pattern.
function periodic(y0,x0,luma,width,height,vertical){
  const step=vertical?width:1,c=vertical?y0:x0,limit=vertical?height:width;
  const center=y0*width+x0;
  for(let period=4;period<=16;period++){
    if(c<period+3||c+period+3>=limit)continue;
    let diff=0,contrast=0;
    for(let j=-3;j<=3;j++){
      const i=center+j*step,v=luma[i];
      diff+=Math.abs(v-luma[i-period*step])+Math.abs(v-luma[i+period*step]);
      contrast+=Math.abs(v-luma[i+(period>>1)*step]);
    }
    if(contrast>185&&diff<.27*contrast)return true;
  }
  return false;
}

export function inspectMaterial(frame,mark){
  const {data,width:w,height:h}=frame;
  const manual=validMask(mark)?Uint8Array.from(mark,Number):new Uint8Array(cells);
  const kind=manual.slice(),confidence=new Uint8Array(cells),blocked=new Uint8Array(cells);
  const tone=new Uint8Array(cells),range=new Uint8Array(cells),clip=new Uint8Array(cells);
  const luma=new Uint8Array(w*h);
  for(let i=0;i<luma.length;i++)luma[i]=(data[i*4]+2*data[i*4+1]+data[i*4+2])>>2;
  for(let k=0;k<cells;k++){
    const a=k%side,b=k/side|0,x0=Math.floor(a*w/side),x1=Math.floor((a+1)*w/side);
    const y0=Math.floor(b*h/side),y1=Math.floor((b+1)*h/side);
    let sum=0,low=255,high=0,bright=0;
    for(let y=y0;y<y1;y++)for(let x=x0;x<x1;x++){
      const v=luma[y*w+x];sum+=v;
      low=Math.min(low,v);high=Math.max(high,v);
      if(v>=246)bright++;
    }
    const n=(x1-x0)*(y1-y0);
    if(!n)continue;
    tone[k]=Math.round(sum/n);range[k]=high-low;clip[k]=Math.round(255*bright/n);
    if(manual[k]){
      blocked[k]=+exclude(manual[k]);
      continue;
    }
    if(range[k]<=8){
      kind[k]=4;confidence[k]=80;
    }else if(range[k]>42){
      const x=(x0+x1)>>1,y=(y0+y1)>>1;
      if(periodic(y,x,luma,w,h,false)||periodic(y,x,luma,w,h,true)){
        kind[k]=6;confidence[k]=68;
      }
    }
  }
  return {kind,manual,confidence,blocked,tone,range,clip,peers:[],base:tone.slice(),variation:new Uint8Array(cells)};
}

// Manual exclusions must be enforced at both ends of a landmark, including
// when a longer loop proposes an observation not in the native track graph.
export function blockedAt(mask,x,y,w,h){
  if(!mask)return false;
  const k=cellAt(x/w,y/h);
  return !!mask.blocked[k]||mask.kind[k]===6;
}

// A measured background substantially behind four nearer edges could be a
// pane, a reflection or a genuine opening. Suggest a region, never a plane.
function panelCandidates(mesh,page){
  const depth=page.depth=new Float32Array(cells);
  const {positions:p,uv,transform:{offset:o,basis:b}}=mesh;
  for(let i=0;i<mesh.count;i++)if(mesh.observed[i]){
    const k=cellAt(uv[i*2],uv[i*2+1]);
    const d=(o[0]-p[i*3])*b[0][2]+(o[1]-p[i*3+1])*b[1][2]+(o[2]-p[i*3+2])*b[2][2];
    if(d>0&&(!depth[k]||d<depth[k]))depth[k]=d;
  }
  const pending=new Uint8Array(cells);
  for(let k=0;k<cells;k++){
    if(!depth[k]||page.manual[k])continue;
    const x=k%side,y=k/side|0;
    const edge=(dx,dy)=>{
      let missing=0;
      for(let u=x+dx,v=y+dy;u>=0&&v>=0&&u<side&&v<side;u+=dx,v+=dy){
        const d=depth[v*side+u];
        if(!d){if(++missing>1)break;continue;}
        if(d<.78*depth[k])return d;
        if(d>1.2*depth[k])break;
      }
      return 0;
    };
    const a=edge(1,0),b=edge(-1,0),c=edge(0,1),d=edge(0,-1);
    if(Math.min(a,b,c,d)*1.18>Math.max(a,b,c,d))pending[k]=1;
  }
  const panels=page.panels=new Uint16Array(cells);
  let id=0;
  for(let k=0;k<cells;k++)if(pending[k]){
    const group=[k];pending[k]=0;
    for(const j of group)for(const n of [j-side,j+side,j-1,j+1]){
      if(!pending[n]||Math.abs(n%side-j%side)>1)continue;
      group.push(n);pending[n]=0;
    }
    if(group.length<4)continue;
    id++;
    for(const j of group)panels[j]=id;
  }
}

function project(camera,p,i,profile,agreement){
  const {offset:o,basis:r}=camera.transform;
  const x=p[3*i]-o[0],y=p[3*i+1]-o[1],z=p[3*i+2]-o[2];
  const d=-(r[0][2]*x+r[1][2]*y+r[2][2]*z);
  if(d<=0)return -1;
  const u=.5+(r[0][0]*x+r[1][0]*y+r[2][0]*z)*camera.focal/(d*camera.width);
  const v=.5-(r[0][1]*x+r[1][1]*y+r[2][1]*z)*camera.focal/(d*camera.height);
  const k=cellAt(u,v);
  if(k<0)return -1;
  const measured=profile?.depth?.[k];
  if(measured&&d>measured*1.09)return -1;
  if(measured&&agreement&&Math.abs(measured-d)<.025*d)agreement.same++;
  return k;
}

const distance=(a,b)=>Math.hypot(...a.offset.map((v,i)=>v-b.offset[i]));
const median=a=>a.sort((x,y)=>x-y)[a.length>>1];
function viewpoints(mesh,stations,atlas){
  const eye=mesh.transform;
  const pool=stations.filter(s=>s.index!==mesh.index&&atlas[s.index]&&s.transform&&
    distance(eye,s.transform)<.65*eye.scale&&s.transform.basis.reduce((n,r,k)=>n+r[2]*eye.basis[k][2],0)>.55);
  const order=s=>(mesh.refs?.includes(s.index)?0:2)+distance(eye,s.transform)/eye.scale;
  const chosen=[];
  for(const s of pool.sort((a,b)=>order(a)-order(b))){
    if(distance(eye,s.transform)<.009*eye.scale||chosen.some(other=>distance(other.transform,s.transform)<.009*eye.scale))continue;
    chosen.push(s);
    if(chosen.length===5)break;
  }
  return chosen;
}

// Median brightness ratios are estimated only over common, unsaturated
// samples. The residual is an appearance diagnostic, not a displacement.
export function compareMaterial(mesh,stations,atlas){
  const page=atlas[mesh.index],{positions,uv,observed}=mesh;
  const support=page.support=new Uint8Array(cells);
  const representative=new Int32Array(cells).fill(-1);
  const error=new Float32Array(cells).fill(Infinity);
  for(let i=0;i<observed.length;i++)if(observed[i]){
    const u=uv[2*i],v=uv[2*i+1],k=cellAt(u,v);
    const d=(u*side-(k%side)-.5)**2+(v*side-(k/side|0)-.5)**2;
    if(d<error[k]){representative[k]=i;error[k]=d;}
  }
  page.peers=viewpoints(mesh,stations,atlas).map(s=>{
    const target=atlas[s.index],sample=new Int16Array(cells).fill(-1),ratios=[];
    for(let k=0;k<cells;k++){
      const i=representative[k];
      if(i<0)continue;
      const agreement={same:0};
      const j=project(s,positions,i,target,agreement);
      support[k]+=agreement.same;
      if(j<0)continue;
      sample[k]=j;
      const a=page.tone[k],b=target.tone[j];
      if(a>25&&a<230&&b>25&&b<230&&!(page.manual[k]&&page.blocked[k])&&!(target.manual[j]&&target.blocked[j]))ratios.push(a/b);
    }
    const gain=ratios.length>=16?Math.max(.5,Math.min(2,median(ratios))):1;
    return {index:s.index,gain,sample};
  });
  for(let k=0;k<cells;k++){
    if(representative[k]<0)continue;
    const values=[page.tone[k]];
    let agreement=0,inconsistent=0;
    for(const {index,sample,gain} of page.peers){
      const j=sample[k],other=atlas[index];
      if(j<0||other.manual[j]&&other.blocked[j])continue;
      const value=Math.min(255,other.tone[j]*gain);
      const delta=page.tone[k]-value;
      values.push(value);
      if(Math.abs(delta)<19)agreement++;
      // A darkening alone is not a specular highlight. Large texture
      // gradients and depth discontinuities also invalidate this comparison.
      if(delta>55&&page.clip[k]>40&&other.clip[j]<15&&other.range[j]<64)inconsistent++;
    }
    page.base[k]=Math.round(median(values));
    page.variation[k]=Math.round(values.at(-1)-values[0]);
    if(page.manual[k])continue;
    if(inconsistent>=2&&!agreement){
      page.kind[k]=3;page.confidence[k]=Math.min(96,58+inconsistent*12);
      // A moving glint cannot invalidate independently confirmed depth.
      page.blocked[k]=+(support[k]<2);
    }else if(page.panels?.[k]&&page.kind[k]!==6){
      page.kind[k]=7;page.confidence[k]=60;
    }else if(page.kind[k]===6&&agreement<2){
      page.confidence[k]=62;
    }else if(page.variation[k]>55&&agreement<2){
      page.kind[k]=7;page.confidence[k]=45;
    }else if(!page.kind[k]&&agreement>=2){
      page.kind[k]=5;page.confidence[k]=Math.min(92,48+10*agreement);
    }
  }
  return page;
}

// Only retain a visual interpolation on a plain region if two independent
// pairs bracket the hole. Never cross a masked panel, interrupt a corner
// or extend beyond the measured side of a doorway.
export function bracketed(mesh,measured,k,page){
  const {cols,rows,width,height,spacing,grid}=mesh;
  const x=k%cols,y=k/cols|0;
  function support(dx,dy){
    for(let r=1;r<=6;r++){
      const u=x+r*dx,v=y+r*dy;
      if(u<0||u>=cols||v<0||v>=rows)return;
      const cell=cellAt((u*spacing+4.5)/width,(v*spacing+4.5)/height);
      if(page.blocked[cell]||page.kind[cell]===6||page.kind[cell]===7)return;
      const j=u+v*cols;
      if(measured[j])return {d:measured[j],r};
      if(!grid[j]||page.kind[cell]!==4)return;
    }
  }
  function pair(a,b){
    if(!a||!b||Math.max(a.d,b.d)>Math.min(a.d,b.d)*1.065)return;
    return (a.r*b.d+b.r*a.d)/(a.r+b.r);
  }
  const h=pair(support(-1,0),support(1,0)),v=pair(support(0,-1),support(0,1));
  return !!(h&&v&&Math.abs(h-v)<.018*h&&Math.abs(grid[k]-(h+v)/2)<.02*h);
}

const nodeAt=(m,i)=>Math.round((m.uv[2*i]*m.width-4.5)/m.spacing)+
  m.cols*Math.round((m.uv[2*i+1]*m.height-4.5)/m.spacing);

// Compact positions as well as faces: a hidden vertex must not remain in
// a PLY, a visibility test, a future seed or an observed GLB.
function compact(mesh,reject){
  const {triangles:t,count,uv,positions,observed,rgb}=mesh;
  const ids=new Uint32Array(count);
  let length=0;
  for(let i=0;i<t.length;i+=3){
    const a=t[i],b=t[i+1],c=t[i+2];
    if(reject[a]||reject[b]||reject[c])continue;
    ids[a]=ids[b]=ids[c]=1;length+=3;
  }
  if(!length)return;
  let n=0,measured=0,added=0,base=0;
  const end=mesh.detailPatch?.start??count,neural=end-(mesh.neural?.added||0);
  const grid=mesh.grid?.slice();
  for(let i=0;i<count;i++){
    if(!ids[i]){
      if(grid&&i<end)grid[nodeAt(mesh,i)]=0;
      continue;
    }
    ids[i]=++n;measured+=observed[i];
    if(i<end){base++;if(i>=neural)added++;}
  }
  if(!measured)return;
  const out={...mesh,count:n,measured,grid,triangles:new Uint16Array(length),
    uv:new Float32Array(n*2),positions:new Float32Array(n*3),observed:new Uint8Array(n),
    coverage:mesh.coverage*length/t.length};
  if(rgb)out.rgb=new Uint8Array(3*n);
  if(mesh.detailPatch)out.detailPatch={...mesh.detailPatch,start:base};
  if(mesh.neural)out.neural={...mesh.neural,added,baseCoverage:Math.min(out.coverage,mesh.neural.baseCoverage)};
  for(let i=0;i<count;i++)if(ids[i]){
    const j=ids[i]-1;
    out.observed[j]=observed[i];
    out.uv[2*j]=uv[2*i];out.uv[2*j+1]=uv[2*i+1];
    for(let c=0;c<3;c++){
      out.positions[3*j+c]=positions[3*i+c];
      if(rgb)out.rgb[3*j+c]=rgb[3*i+c];
    }
  }
  for(let i=0,j=0;i<t.length;i+=3)if(ids[t[i]]&&ids[t[i+1]]&&ids[t[i+2]]){
    for(let a=0;a<3;a++)out.triangles[j++]=ids[t[i+a]]-1;
  }
  return out;
}

// Keep the archival photo intact. Limit changes to the point display
// when other cameras confirm geometry beneath a moving highlight.
function pointAppearance(mesh,page){
  if(!mesh.rgb||mesh.highlights||!page.kind.includes(3))return mesh;
  let rgb,changed=0;
  for(let i=0;i<mesh.count;i++){
    const k=cellAt(mesh.uv[2*i],mesh.uv[i*2+1]);
    if(page.kind[k]!==3||page.manual[k]||!(page.support?.[k]>=2)||page.variation[k]<55)continue;
    const p=3*i,c=mesh.rgb,luma=(c[p]+2*c[p+1]+c[p+2])*.25;
    if(luma<227||page.base[k]>=luma)continue;
    const scale=1-Math.min(.32,1-page.base[k]/luma)*Math.min(1,(luma-227)/24);
    rgb??=c.slice();
    for(let j=0;j<3;j++)rgb[p+j]=Math.round(c[p+j]*scale);
    changed++;
  }
  return rgb?{...mesh,rgb,highlights:changed}:mesh;
}

export function guardMaterial(mesh,atlas,stations=[],early=false){
  const page=atlas?.[mesh.index];
  if(!page)return mesh;
  const {count,uv,observed,positions}=mesh;
  const peers=stations.filter(s=>s.index!==mesh.index&&s.transform&&atlas[s.index]?.blocked.some(Boolean)&&
    (mesh.refs?.includes(s.index)||distance(mesh.transform,s.transform)<mesh.transform.scale*.28));
  if(!peers.length&&!page.blocked.some(Boolean)&&(early||count===mesh.measured))return early?mesh:pointAppearance(mesh,page);
  const reject=new Uint8Array(count),end=mesh.detailPatch?.start??count;
  const measured=mesh.grid&&!early?new Float32Array(mesh.grid.length):null;
  for(let i=0;i<count;i++){
    const k=cellAt(uv[2*i],uv[2*i+1]);
    let stop=!!page.blocked[k];
    if(!stop&&page.manual[k]!==8&&page.manual[k]!==5){
      let masks=0;
      for(const camera of peers){
        const other=atlas[camera.index];
        const q=project(camera,positions,i,other);
        if(q<0||!other.blocked[q]||!other.manual[q])continue;
        if(mesh.refs?.includes(camera.index)||++masks>=2){stop=true;break;}
      }
    }
    if(stop)reject[i]=1;
    else if(measured&&observed[i]&&i<end){
      const at=nodeAt(mesh,i);
      measured[at]=mesh.grid[at];
    }
  }
  if(!early)for(let i=0;i<end;i++)if(!observed[i]&&!reject[i]){
    const k=cellAt(uv[2*i],uv[2*i+1]);
    if(page.kind[k]===4){
      if(!page.peers?.length||!measured||!bracketed(mesh,measured,nodeAt(mesh,i),page))reject[i]=1;
    }else if(page.kind[k]===3||page.kind[k]===6||page.kind[k]===7)reject[i]=1;
  }
  if(!reject.some(Boolean))return early?mesh:pointAppearance(mesh,page);
  const out=compact(mesh,reject);
  if(out){
    out.withheld=(mesh.withheld||0)+count-out.count;
    out.withheldObserved=(mesh.withheldObserved||0)+mesh.measured-out.measured;
  }
  return out&&!early?pointAppearance(out,page):out;
}

export function reviewMaterials(model,atlas){
  if(!atlas?.length)return model;
  const groups=[],registration=[];
  for(const [i,group] of model.groups.entries()){
    const cameras=model.registration?.[i]?.stations||group;
    const views=cameras.map(s=>group.find(m=>m.index===s.index)||s);
    for(const m of group)if(atlas[m.index])panelCandidates(m,atlas[m.index]);
    for(const m of group)if(atlas[m.index])compareMaterial(m,views,atlas);
    const safe=group.map(m=>guardMaterial(m,atlas,views)).filter(Boolean);
    if(!safe.length)continue;
    groups.push(safe);
    if(model.registration)registration.push(model.registration[i]);
  }
  const accepted=groups.reduce((sum,g)=>sum+g.length,0);
  return {...model,groups,accepted,linked:accepted-groups.length,
    registration:model.registration?registration:undefined,materials:atlas};
}
