// Monocular disparity has unknown scale and shift. Only the stereo grid
// anchors it. Nothing inferred here is a source of stereo observations.
import {measuredGrid,neighbours} from './DenseDepth.mjs';
import {gridFaces,toScene} from './ScanStructure.mjs';

function resample(mesh,{map,w,h}){
  const {cols,rows,width,height,spacing}=mesh;
  if(!(w>1&&h>1&&map?.length===w*h))return;
  const out=new Float32Array(cols*rows);
  for(let v=0;v<rows;v++)for(let u=0;u<cols;u++){
    const x=Math.max(0,Math.min(w-1,(u*spacing+4.5)*w/width-.5));
    const y=Math.max(0,Math.min(h-1,(v*spacing+4.5)*h/height-.5));
    const i=Math.min(w-2,x|0),j=Math.min(h-2,y|0),k=i+j*w;
    const a=map[k]+(map[k+1]-map[k])*(x-i),b=map[k+w]+(map[k+w+1]-map[k+w])*(x-i);
    const d=a+(b-a)*(y-j);
    if(!Number.isFinite(d)||d<0)return;
    out[u+v*cols]=d;
  }
  return out;
}

// Fit inverse depth, limiting the influence of extreme foreground samples.
// Check complete 8x8 blocks that are withheld from both calibration stages.
function align(raw,anchors,fit){
  let gain=0,shift=0;
  for(let pass=0;pass<6;pass++){
    let n=0,sx=0,sy=0,sxx=0,sxy=0;
    for(const k of fit){
      const x=raw[k],y=anchors[k];
      const weight=1/(y*y*Math.max(.05,pass?Math.abs((gain*x+shift)/y-1):1));
      n+=weight;sx+=weight*x;sy+=weight*y;sxx+=weight*x*x;sxy+=weight*x*y;
    }
    const det=sxx*n-sx*sx;
    if(!(det>1e-6*n*sxx))return;
    gain=(sxy*n-sx*sy)/det;shift=(sy-gain*sx)/n;
  }
  if(!(gain>0&&Number.isFinite(gain)&&Number.isFinite(shift)))return;
  const levels=fit.map(k=>anchors[k]).sort((a,b)=>a-b);
  const lo=levels[Math.floor(.01*levels.length)]*.52,hi=levels[Math.floor(.99*levels.length)]*1.85;
  const log=new Float32Array(raw.length);
  for(let i=0;i<log.length;i++)log[i]=Math.log(Math.min(hi,Math.max(lo,gain*raw[i]+shift)));
  return log;
}

// Coarse-to-fine solve for a smooth log-disparity correction. A depth
// discontinuity cuts the conductance of the graph, even on a plain wall.
function diffuse(log,anchors,width,height){
  const n=log.length,bias=new Float32Array(n),right=new Float32Array(n),down=new Float32Array(n);
  const link=d=>1/(1+(d/.08)**2)**2;
  if(Math.min(width,height)>=10){
    const w=Math.ceil(width/2),h=Math.ceil(height/2);
    const coarse=new Float32Array(w*h),known=new Float32Array(w*h);
    for(let y=0;y<height;y+=2)for(let x=0;x<width;x+=2){
      const j=(y>>1)*w+(x>>1),i=y*width+x;
      let total=0,mass=0,count=0,z=0;
      for(let v=y;v<=y+1&&v<height;v++)for(let u=x;u<=x+1&&u<width;u++){
        const k=v*width+u,weight=link(log[i]-log[k]);
        z+=weight*log[k];count+=weight;
        if(anchors[k]){
          const diff=Math.log(anchors[k])-log[k];
          if(Math.abs(diff)<.55){total+=weight*diff;mass+=weight;}
        }
      }
      coarse[j]=z/count;
      if(mass>=.49)known[j]=Math.exp(coarse[j]+total/mass);
    }
    const coarseBias=diffuse(coarse,known,w,h);
    for(let y=0;y<height;y++)for(let x=0;x<width;x++){
      const k=x+y*width,j=(y>>1)*w+(x>>1);
      if(Math.abs(log[k]-coarse[j])<.18)bias[k]=coarseBias[j];
    }
  }
  const weight=new Float32Array(n),obs=new Float32Array(n);
  for(let k=0;k<n;k++){
    if(k%width!==width-1)right[k]=link(log[k]-log[k+1]);
    if(k+width<n)down[k]=link(log[k]-log[k+width]);
    if(!anchors[k])continue;
    const diff=Math.log(anchors[k])-log[k];
    if(Math.abs(diff)>.55)continue;
    weight[k]=Math.min(4,.46/Math.max(.01,Math.abs(diff-bias[k])));
    obs[k]=weight[k]*diff;
  }
  for(let pass=0;pass<10;pass++)for(let i=0;i<n;i++){
    const k=pass%2?n-1-i:i;
    let value=obs[k],sum=weight[k]+.003;
    if(k>0){value+=right[k-1]*bias[k-1];sum+=right[k-1];}
    if(k+1<n){value+=right[k]*bias[k+1];sum+=right[k];}
    if(k>=width){value+=down[k-width]*bias[k-width];sum+=down[k-width];}
    if(k+width<n){value+=down[k]*bias[k+width];sum+=down[k];}
    bias[k]=value/sum;
  }
  return bias;
}

export function calibrateDepth(mesh,prediction){
  const raw=resample(mesh,prediction);
  if(!raw)return;
  return calibrateDisparity(raw,measuredGrid(mesh),mesh.cols,mesh.rows);
}

// Mask whole blocks while fitting the scale, shift and spatial correction.
// This test is shared by the live stereo grid and registered object samples.
export function calibrateDisparity(raw,anchors,cols,rows){
  if(raw?.length!==cols*rows||anchors?.length!==raw.length||raw.some(v=>!Number.isFinite(v)||v<0))return;
  const fit=[],test=[];
  for(let k=0;k<anchors.length;k++)if(anchors[k]>0){
    const block=(Math.floor(k%cols/8)+3*Math.floor(k/cols/8))%5;
    (block?fit:test).push(k);
  }
  if(fit.length<150||test.length<40)return;
  const log=align(raw,anchors,fit);
  if(!log)return;
  const train=anchors.slice();
  for(const i of test)train[i]=0;
  const bias=diffuse(log,train,cols,rows);
  const errors=test.map(i=>Math.abs(Math.exp(log[i]+bias[i])/anchors[i]-1)).sort((a,b)=>a-b);
  const median=errors[errors.length>>1],p90=errors[Math.floor(.9*errors.length)];
  const corrected=diffuse(log,anchors,cols,rows);
  for(let i=0;i<log.length;i++)log[i]=Math.exp(log[i]+corrected[i]);
  return {depth:log,anchors,median,p90,checks:test.length};
}

export function gridColors({cols,rows,spacing,width:w},rgba){
  const rgb=new Uint8Array(3*cols*rows);
  for(let j=0;j<rows;j++)for(let i=0;i<cols;i++){
    const p=4*(4+i*spacing+w*(4+j*spacing)),k=3*(i+j*cols);
    rgb[k]=rgba[p];rgb[k+1]=rgba[p+1];rgb[k+2]=rgba[p+2];
  }
  return rgb;
}

export function rebuildPatch(mesh,field,patch){
  const rgb=new Uint8Array(3*patch.count);
  for(let i=0;i<patch.count;i++){
    const u=Math.round((patch.uv[i*2]*mesh.width-4.5)/mesh.spacing);
    const v=Math.round((patch.uv[i*2+1]*mesh.height-4.5)/mesh.spacing);
    const k=3*(u+v*mesh.cols);
    for(let c=0;c<3;c++)rgb[i*3+c]=field.rgb[k+c];
  }
  return {...mesh,...toScene(patch,mesh.transform),rgb};
}

// Keep the cue in a separate buffer. Consistency is evaluated against
// immutable views. No accepted patch can act as evidence for the next one.
// Limit extrapolation to a connected neighbourhood of a stereo anchor.
// Crossing a sharp depth step has a higher cost than walking on a wall.
function distanceToAnchor(prior,cols,rows){
  const distance=new Float32Array(cols*rows).fill(1e6);
  const {depth,anchors}=prior;
  function relax(k,j){
    const jump=Math.abs(depth[k]-depth[j])/Math.min(depth[k],depth[j]);
    if(jump<.13)distance[k]=Math.min(distance[k],distance[j]+1+80*jump*jump);
  }
  for(let i=0;i<distance.length;i++){
    if(anchors[i]&&Math.abs(depth[i]-anchors[i])<.08*anchors[i])distance[i]=0;
    if(i%cols)relax(i,i-1);
    if(i>=cols)relax(i,i-cols);
  }
  for(let i=distance.length-1;i>=0;i--){
    if(i%cols<cols-1)relax(i,i+1);
    if(i+cols<distance.length)relax(i,i+cols);
  }
  return distance;
}

export function supportedPrior(target,fields){
  const {width,height,cols,rows,spacing,transform,focal:f,prior,rgb}=target;
  if(!prior)return;
  const views=neighbours(target,fields).filter(v=>v.b.prior);
  if(!views.length)return;
  const distance=distanceToAnchor(prior,cols,rows);
  const radius=Math.min(cols,rows)*.30;
  const result=new Float32Array(cols*rows);
  for(let y=0;y<rows;y++)for(let x=0;x<cols;x++){
    const k=x+y*cols;
    if(prior.anchors[k])continue;
    const d=prior.depth[k];
    const rx=(x*spacing+4-width/2)/f,ry=(y*spacing+4-height/2)/f;
    let sum=0,weight=0,support=0,conflict=0,direct=0;
    for(const {R,t,b} of views){
      const a=R[0][0]*rx+R[0][1]*ry+R[0][2],c=R[1][0]*rx+R[1][1]*ry+R[1][2];
      const along=R[2][0]*rx+R[2][1]*ry+R[2][2],z=along+d*t[2];
      if(z<.28||along<.35)continue;
      const u=(a+d*t[0])/z,v=(c+d*t[1])/z;
      const px=(u*f+width/2-4)/b.spacing,py=(v*f+height/2-4)/b.spacing;
      const i=Math.round(px),j=Math.round(py);
      if(i<0||j<0||i>=b.cols||j>=b.rows)continue;
      const speed=f*d/z*Math.hypot(t[0]-u*t[2],t[1]-v*t[2]);
      if(speed<2)continue;
      const m=i+j*b.cols,obs=b.prior.anchors[m];
      // Subpixel sampling avoids moving smooth planes to the nearest cell.
      // Require the same layer at all four corners, including on silhouettes.
      let value=obs||b.prior.depth[m];
      if(px>=0&&py>=0&&px<b.cols-1&&py<b.rows-1){
        const a=px|0,c=py|0,q=a+c*b.cols;
        const {anchors,depth}=b.prior;
        const l=anchors[q]||depth[q],r=anchors[q+1]||depth[q+1];
        const s=anchors[q+b.cols]||depth[q+b.cols],t=anchors[q+b.cols+1]||depth[q+b.cols+1];
        if(Math.min(l,r,s,t)*1.08>Math.max(l,r,s,t)){
          const top=l+(r-l)*(px-a),bottom=s+(t-s)*(px-a);
          value=top+(bottom-top)*(py-c);
        }
      }
      const other=value*transform.scale/b.transform.scale;
      const error=other*z/d-1;
      if(error>.12)continue; // A nearer object occludes this ray.
      if(error<-.12){if(obs)conflict++;continue;}
      const delta=Math.max(Math.abs(rgb[3*k]-b.rgb[3*m]),Math.abs(rgb[3*k+1]-b.rgb[3*m+1]),Math.abs(rgb[3*k+2]-b.rgb[3*m+2]));
      if(delta>42||Math.abs(error)*speed>5)continue;
      const denom=1-other*t[2];
      if(denom<.2)continue;
      const candidate=other*along/denom;
      if(Math.abs(candidate-d)>.12*d)continue;
      const w=(obs?2:1)/(1+240*error*error+delta*delta/450);
      sum+=w*candidate;weight+=w;support++;
      if(obs)direct++;
    }
    if(conflict>=2)continue;
    if((weight<.3||support<2&&!direct)&&
       (conflict||distance[k]>radius||prior.median>.035||prior.p90>.165))continue;
    result[k]=(2*d+sum)/(2+weight);
  }
  return result;
}

// Append only new triangles. Keep original vertices, colors, point order
// and face winding byte-for-byte. The observed flag of every new vertex is 0.
export function extendSurface(mesh,field,grid){
  const {cols,rows,spacing,width,height,focal,transform}=mesh;
  if(cols*rows>65535)return;
  const lookup=new Int32Array(grid.length).fill(-1);
  for(let i=0;i<mesh.count;i++){
    const x=Math.round((mesh.uv[2*i]*width-4.5)/spacing);
    const y=Math.round((mesh.uv[2*i+1]*height-4.5)/spacing);
    lookup[x+y*cols]=i;
  }
  const extra=[],uv=[],rgb=[],tri=[];
  function face(a,b,c){
    if(mesh.grid[a]&&mesh.grid[b]&&mesh.grid[c])return;
    const min=Math.min(grid[a],grid[b],grid[c]);
    if(!min||Math.max(grid[a],grid[b],grid[c])>1.10*min)return;
    for(const k of [a,b,c]){
      if(lookup[k]<0){
        const x=(k%cols)*spacing+4,y=Math.floor(k/cols)*spacing+4,z=1/grid[k];
        lookup[k]=mesh.count+extra.length/3;
        extra.push((x-width/2)*z/focal,(height/2-y)*z/focal,-z);
        uv.push((x+.5)/width,(y+.5)/height);
        rgb.push(field.rgb[3*k],field.rgb[3*k+1],field.rgb[3*k+2]);
      }
      tri.push(lookup[k]);
    }
  }
  gridFaces(cols,rows,grid,face,mesh.grid);
  const added=extra.length/3;
  if(added<24)return;
  for(let i=0;i<grid.length;i++)if(lookup[i]<0)grid[i]=0;
  function join(first,second){
    const array=new first.constructor(first.length+second.length);
    array.set(first);array.set(second,first.length);return array;
  }
  const positions=join(mesh.positions,toScene({positions:Float32Array.from(extra)},transform).positions);
  const triangles=join(mesh.triangles,tri);
  const observed=join(mesh.observed,new Uint8Array(added));
  return {...mesh,count:mesh.count+added,positions,triangles,observed,grid,
    uv:join(mesh.uv,uv),rgb:join(mesh.rgb,rgb),coverage:triangles.length/(6*(cols-1)*(rows-1))};
}

export function guideGroup(group,fields,predictions){
  const views=group.map((mesh,i)=>{
    const prediction=predictions.get(mesh.index);
    const prior=prediction&&calibrateDepth(mesh,prediction);
    if(!prior||!(prior.median<.055&&prior.p90<.20))return fields[i];
    return {...fields[i],prior};
  });
  return group.map((mesh,i)=>{
    const target=views[i],proposal=supportedPrior(target,views);
    if(!proposal)return mesh;
    const {cols,rows}=mesh,grid=mesh.grid.slice();
    let added=0;
    for(let y=1;y<rows-1;y++)for(let x=1;x<cols-1;x++){
      const k=x+y*cols,d=proposal[k];
      if(grid[k]||!d)continue;
      let ok=0,bad=0;
      for(let v=k-cols;v<=k+cols;v+=cols)for(let u=v-1;u<=v+1;u++){
        if(u===k)continue;
        if(Math.abs((mesh.grid[u]||proposal[u])-d)<.10*d)ok++;
        else if(target.prior.anchors[u])bad++;
      }
      if(ok>=3&&bad<2){grid[k]=d;added++;}
    }
    if(added<24)return mesh;
    const patch=extendSurface(mesh,target,grid);
    if(!patch)return mesh;
    const {median,p90,checks}=target.prior;
    const neural={median,p90,checks,baseCoverage:mesh.coverage,added:patch.count-mesh.count};
    return {...patch,neural};
  });
}
