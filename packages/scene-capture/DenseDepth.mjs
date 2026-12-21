// A depth sample is an inverse distance along the optical axis. In this
// representation a slanted plane is affine in pixel coordinates. Fit locally
// on one depth layer and use that plane only to propose a search interval.
function surfaceHint(source,gray,w,x,y,buf){
  const {grid,cols,rows,spacing}=source;
  const u=Math.round((x-4)/spacing),v=Math.round((y-4)/spacing);
  const mid=gray[x+w*y];
  let n=0,top=0,center=0;
  for(let j=Math.max(0,v-2);j<=Math.min(rows-1,v+2);j++){
    for(let i=Math.max(0,u-2);i<=Math.min(cols-1,u+2);i++){
      const d=grid[i+cols*j];
      if(!d)continue;
      const dx=4+spacing*i-x,dy=4+spacing*j-y;
      const color=gray[x+dx+w*(y+dy)]-mid;
      const wt=1/(1+(dx*dx+dy*dy)/(spacing*spacing)+color*color/256);
      if(wt>top){top=wt;center=d;}
      buf[n++]=d;buf[n++]=wt;buf[n++]=dx;buf[n++]=dy;
    }
  }
  if(n<12||top<.085)return;
  let sw=0,sx=0,sy=0,sz=0,xx=0,yy=0,xy=0,xz=0,yz=0,m=0;
  for(let k=0;k<n;k+=4){
    const z=buf[k],x=buf[k+2],y=buf[k+3],r=(z-center)/center;
    if(Math.abs(r)>.083)continue;
    const wt=buf[k+1]/(1+400*r*r);
    sw+=wt;sx+=wt*x;sy+=wt*y;sz+=wt*z;
    xx+=wt*x*x;yy+=wt*y*y;xy+=wt*x*y;xz+=wt*x*z;yz+=wt*y*z;m++;
  }
  if(m<3||sw<.34)return;
  xx-=sx*sx/sw;yy-=sy*sy/sw;xy-=sx*sy/sw;xz-=sx*sz/sw;yz-=sy*sz/sw;
  const det=xx*yy-xy*xy;
  let a=0,b=0;
  if(m>=5&&det>.02*(xx+yy)**2){
    a=(xz*yy-yz*xy)/det;b=(yz*xx-xz*xy)/det;
    if((a*a+b*b)*spacing*spacing>(.038*center)**2)a=b=0;
  }
  const d=(sz-sx*a-sy*b)/sw;
  if(Math.abs(d-center)>.06*center)return;
  return {d,a,b};
}

// Linearize the projection of a patch through a local plane. The Jacobian
// accounts for rotation, perspective and surface tilt between the cameras.
function project(view,rx,ry,seed,f,stride){
  const {R,t}=view;
  const a=R[0][0]*rx+R[0][1]*ry+R[0][2];
  const b=R[1][0]*rx+R[1][1]*ry+R[1][2];
  const c=R[2][0]*rx+R[2][1]*ry+R[2][2];
  const z=c+t[2]*seed.d;
  if(z<.25)return false;
  const u=(a+seed.d*t[0])/z,v=(b+seed.d*t[1])/z;
  const du=f*(t[0]-u*t[2])/z,dv=f*(t[1]-v*t[2])/z;
  view.x=f*u+view.image.w*.5;view.y=f*v+view.image.h*.5;
  view.du=du;view.dv=dv;
  view.xx=stride*((R[0][0]-u*R[2][0])/z+du*seed.a);
  view.xy=stride*((R[0][1]-u*R[2][1])/z+du*seed.b);
  view.yx=stride*((R[1][0]-v*R[2][0])/z+dv*seed.a);
  view.yy=stride*((R[1][1]-v*R[2][1])/z+dv*seed.b);
  view.mx=2*(Math.abs(view.xx)+Math.abs(view.xy));
  view.my=2*(Math.abs(view.yx)+Math.abs(view.yy));
  return true;
}

// Bilinear patch correlation at subpixel locations. Reject a match if
// either auxiliary camera sees a flat, clipped or occluded patch.
function agreement(views,offset,patch,sum,variance){
  let total=0;
  for(const view of views){
    const {image:{w,h,gray:g},xx,xy,yx,yy,mx,my}=view;
    const x=view.x+offset*view.du,y=view.y+offset*view.dv;
    if(x<mx||x>=w-mx-1||y<my||y>=h-my-1)return -1;
    let s=0,sq=0,dot=0,k=0;
    for(let j=-2;j<=2;j++){
      let px=x-2*xx+j*xy,py=y-2*yx+j*yy;
      for(let i=0;i<5;i++,px+=xx,py+=yx){
        const ix=px|0,iy=py|0,fx=px-ix,fy=py-iy,p=ix+w*iy;
        const sample=(1-fy)*(g[p]+fx*(g[p+1]-g[p]))+fy*(g[p+w]+fx*(g[p+w+1]-g[p+w]));
        s+=sample;sq+=sample*sample;dot+=patch[k++]*sample;
      }
    }
    const spread=sq-s*s/25;
    if(spread<38||Math.abs(sum-s)>25*22)return -1;
    const ncc=(dot-s*sum/25)/Math.sqrt(variance*spread);
    if(ncc<.64)return -1;
    total+=ncc;
  }
  return total*.5;
}

export function densify(image,cameras,f,source,target,guide,alternate){
  const {gray,w,h}=image,{cols,rows,spacing}=target;
  const out=new Float32Array(cols*rows),buf=new Float64Array(100),patch=new Float64Array(25);
  const views=cameras.map(({image,R,t})=>({image,R,t}));
  const other=alternate?.map(({image,R,t})=>({image,R,t}));
  const stride=Math.max(2,Math.round(Math.max(w,h)/285));
  function match(views,seed,x,y,stride,threshold){
    const mid=x+y*w;
    let sum=0,sq=0,m=0;
    for(let v=-2;v<=2;v++)for(let u=-2;u<=2;u++){
      const c=patch[m++]=gray[mid+stride*(v*w+u)];
      sum+=c;sq+=c*c;
    }
    const variance=sq-sum*sum/25;
    if(variance<48)return 0;
    const rx=(x-w*.5)/f,ry=(y-h*.5)/f;
    let speed=0;
    for(const view of views){
      if(!project(view,rx,ry,seed,f,stride))return 0;
      speed=Math.max(speed,view.du*view.du+view.dv*view.dv);
    }
    if(speed*seed.d*seed.d<16)return 0;
    const step=Math.min(.036*seed.d,.85/Math.sqrt(speed));
    const s=agreement(views,0,patch,sum,variance);
    const a=agreement(views,-step,patch,sum,variance);
    const b=agreement(views,step,patch,sum,variance);
    const best=Math.max(s,a,b);
    if(best<threshold)return 0;
    let delta=s===best?0:a>b?-1:1;
    if(!delta&&a>0&&b>0&&2*s-a-b>.008)delta=(b-a)*.5/(2*s-a-b);
    return seed.d+step*delta;
  }
  for(let j=0;j<rows;j++)for(let i=0;i<cols;i++){
    const x=4+i*spacing,y=4+j*spacing,k=i+j*cols;
    const exact=(x-4)%source.spacing===0&&(y-4)%source.spacing===0;
    const id=exact?(x-4)/source.spacing+source.cols*((y-4)/source.spacing):-1;
    const anchor=exact&&!source.suggested?.[id]?source.grid[id]:0;
    if(anchor)out[k]=anchor;
    if(x<2*stride||x>=w-2*stride||y<2*stride||y>=h-2*stride)continue;
    const local=surfaceHint(source,gray,w,x,y,buf);
    const aligned=guide&&(!local||guide.prior)?surfaceHint(guide,gray,w,x,y,buf):null;
    const seed=aligned||local;
    if(!seed)continue;
    let depth=match(views,seed,x,y,stride,.81);
    if(!depth&&other)depth=match(other,seed,x,y,stride,.84);
    if(!depth&&x>=4*stride&&x<w-4*stride&&y>=4*stride&&y<h-4*stride){
      depth=match(views,seed,x,y,2*stride,.84);
      if(!depth&&other)depth=match(other,seed,x,y,2*stride,.86);
    }
    if(depth&&(!anchor||Math.abs(anchor-depth)<.04*anchor||aligned))out[k]=depth;
  }
  return out;
}

// Reproject only independently observed samples. A foreground sample wins
// when two layers compete for the same cell. This buffer proposes depths,
// it never becomes a surface or counts as support on its own.
export function projectSeeds(fields,origin,index,w,h,f,spacing){
  const cols=Math.floor((w-9)/spacing)+1,rows=Math.floor((h-9)/spacing)+1;
  const grid=new Float32Array(cols*rows);
  const views=fields.map(b=>{
    const {R,t}=relativeCamera(b.transform,origin);
    return {b,R,t,scale:b.transform.scale/origin.scale,dist:Math.hypot(...t)};
  }).filter(v=>v.R[2][2]>.35).sort((a,b)=>a.dist-b.dist).slice(0,5);
  // Keep the same camera's measured depths as the first choice in HQ.
  for(const {b,R,t,scale} of views){
    const same=b.index===index;
    for(let j=0;j<b.rows;j++){
      const ry=(4+j*b.spacing-b.height*.5)/b.focal;
      for(let i=0;i<b.cols;i++){
        const d=b.depth[i+b.cols*j];
        if(!d)continue;
        const rx=(4+i*b.spacing-b.width*.5)/b.focal;
        const z=R[2][0]*rx+R[2][1]*ry+R[2][2]+t[2]*d;
        if(z<.25)continue;
        const u=Math.round((f*(R[0][0]*rx+R[0][1]*ry+R[0][2]+t[0]*d)/z+w*.5-4)/spacing);
        const v=Math.round((f*(R[1][0]*rx+R[1][1]*ry+R[1][2]+t[1]*d)/z+h*.5-4)/spacing);
        if(u<0||v<0||u>=cols||v>=rows)continue;
        const p=u+cols*v,value=d/(z*scale);
        if(same)grid[p]=-value;
        else if(grid[p]>=0&&value>grid[p])grid[p]=value;
      }
    }
  }
  for(let i=0;i<grid.length;i++)grid[i]=Math.abs(grid[i]);
  return {grid,cols,rows,spacing};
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

// Filled triangles are for visualization only. They cannot vote when
// checking depth in another camera or during a higher-resolution pass.
export function measuredGrid(mesh){
  const {cols,rows,width,height,grid,spacing,uv,observed}=mesh;
  const values=new Float32Array(cols*rows);
  for(let i=0;i<observed.length;i++)if(observed[i]){
    const u=Math.round((uv[2*i]*width-4.5)/spacing);
    const v=Math.round((uv[2*i+1]*height-4.5)/spacing);
    values[u+cols*v]=grid[u+cols*v];
  }
  return values;
}

export function depthField(mesh){
  const {index,width,height,cols,rows,focal,spacing,transform}=mesh;
  return {index,width,height,cols,rows,focal,spacing,transform,depth:measuredGrid(mesh)};
}

// Only votes from compatible depths may move an observed vertex, and only
// along its original ray. A camera seeing a closer surface is occluded. It
// cannot invalidate a point behind it. A point in front of two independent
// interiors with no supporting view, however, is a likely floating fragment.
export function checkDepth(mesh,fields){
  const {index,transform:origin,width:w,height:h,focal:f,positions,grid,observed,uv,spacing,cols,rows}=mesh;
  const cameras=fields.filter(b=>b.index!==index).map(b=>{
    const {R,t}=relativeCamera(origin,b.transform);
    return {...b,R,t,scale:b.transform.scale/origin.scale,distance:Math.hypot(...t)};
  }).filter(b=>b.distance>.001&&b.R[2][2]>.35).sort((a,b)=>a.distance-b.distance).slice(0,6);
  if(!cameras.length)return;
  // Uncertain (0), contradicted (1) or independently supported (2).
  const verdict=new Uint8Array(mesh.count);
  let rejected=0;
  for(let i=0;i<mesh.count;i++){
    if(!observed[i])continue;
    const x=Math.round(uv[2*i]*w-.5),y=Math.round(uv[2*i+1]*h-.5);
    const k=(x-4)/spacing+(y-4)/spacing*cols;
    const rx=(x-w*.5)/f,ry=(y-h*.5)/f,d=grid[k];
    let weight=0,total=0,behind=0,close=false;
    for(const view of cameras){
      const {R,t,scale,depth:G,cols:W}=view;
      const axial=R[2][0]*rx+R[2][1]*ry+R[2][2],z=axial+d*t[2];
      if(z<.2||axial<.2)continue;
      const ax=R[0][0]*rx+R[0][1]*ry+R[0][2],ay=R[1][0]*rx+R[1][1]*ry+R[1][2];
      const u=Math.round(((ax+d*t[0])*view.focal/z+view.width*.5-4)/view.spacing);
      const v=Math.round(((ay+d*t[1])*view.focal/z+view.height*.5-4)/view.spacing);
      if(u<1||v<1||u>=W-1||v>=view.rows-1)continue;
      const p=u+v*W,value=G[p];
      if(!value)continue;
      const delta=value*z/(d*scale)-1;
      if(Math.abs(delta)<.06)close=true;
      if(Math.abs(delta)<.045){
        const estimate=axial/(scale/value-t[2]);
        if(Math.abs(estimate-d)>.045*d)continue;
        const wt=1/(1+1600*delta*delta);
        weight+=wt;total+=estimate*wt;
      }else if(delta<-.08){
        // Ignore silhouettes and incomplete support in the other view.
        const t=.045*value;
        if((Math.abs(G[p-1]-value)<t)+(Math.abs(G[p+1]-value)<t)+
          (Math.abs(G[p-W]-value)<t)+(Math.abs(G[p+W]-value)<t)>=3)behind++;
      }
    }
    if(!close&&behind>=2){verdict[i]=1;rejected++;continue;}
    if(!weight)continue;
    verdict[i]=2;
    const next=(total+d*1.35)/(weight+1.35);
    grid[k]=next;
    const factor=d/next;
    for(let j=0;j<3;j++)positions[3*i+j]=origin.offset[j]+(positions[3*i+j]-origin.offset[j])*factor;
  }
  if(rejected){
    const triangles=mesh.triangles;
    let used=0;
    const linked=new Uint8Array(mesh.count);
    for(let k=0;k<triangles.length;k+=3){
      const a=triangles[k],b=triangles[k+1],c=triangles[k+2];
      if(verdict[a]===1||verdict[b]===1||verdict[c]===1)continue;
      triangles[used++]=a;triangles[used++]=b;triangles[used++]=c;
      linked[a]=linked[b]=linked[c]=1;
    }
    // Compact the vertex streams as well as the faces. Unreferenced
    // outliers must not change GLB bounds, picking or subsequent proposals.
    const remap=new Uint16Array(mesh.count);
    let count=0;
    for(let i=0;i<mesh.count;i++){
      if(!linked[i]){
        const u=Math.round((uv[2*i]*w-4.5)/spacing),v=Math.round((uv[2*i+1]*h-4.5)/spacing);
        grid[u+cols*v]=0;
        continue;
      }
      remap[i]=count;
      if(count!==i){
        verdict[count]=verdict[i];observed[count]=observed[i];
        uv[2*count]=uv[2*i];uv[2*count+1]=uv[2*i+1];
        for(let j=0;j<3;j++){
          positions[3*count+j]=positions[3*i+j];
          mesh.rgb[3*count+j]=mesh.rgb[3*i+j];
        }
      }
      count++;
    }
    for(let i=0;i<used;i++)triangles[i]=remap[triangles[i]];
    mesh.count=count;
    mesh.observed=observed.slice(0,count);
    mesh.uv=uv.slice(0,2*count);
    mesh.positions=positions.slice(0,3*count);
    mesh.rgb=mesh.rgb.slice(0,3*count);
    mesh.triangles=triangles.slice(0,used);
    mesh.coverage=used/(6*(cols-1)*(rows-1));
  }
  mesh.confirmed=mesh.observed.reduce((n,v,i)=>n+(v&&verdict[i]===2?1:0),0);
  mesh.measured=mesh.observed.reduce((n,v)=>n+v,0);
}
