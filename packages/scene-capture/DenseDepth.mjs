import {completePlanes} from './PlaneSupport.mjs';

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
function agreement(views,offset,patch,sum,variance,count=views.length){
  let total=0;
  for(let i=0;i<count;i++){
    const view=views[i];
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
  return total/count;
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
    const view=relativeCamera(b.transform,origin);
    return {b,view,dist:Math.hypot(...view.t)};
  }).filter(v=>v.view.R[2][2]>.35).sort((a,b)=>a.dist-b.dist).slice(0,5);
  // Negative entries temporarily reserve the same camera's HQ measurements.
  const target={width:w,height:h,cols,rows,spacing,focal:f,transform:origin};
  for(const {b,view} of views)projectField(b,target,grid,view,b.index===index);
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
  // Extra samples inside a locally subdivided face are not grid nodes.
  const count=mesh.detailPatch?.start??observed.length;
  for(let i=0;i<count;i++)if(observed[i]){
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

// Revisit a reference after all the other cameras have been solved. Use
// immutable measurements, never an interpolated triangle or a point recovered
// earlier in this pass. Keep one depth per camera per cell (nearest layer).
function projectField(source,target,grid,view,same=false){
  const {width:w,height:h,cols,rows,focal:f,spacing}=target;
  const {R,t}=view||relativeCamera(source.transform,target.transform);
  const scale=source.transform.scale/target.transform.scale;
  grid??=new Float32Array(rows*cols);
  for(let j=0;j<source.rows;j++){
    const ry=(4+j*source.spacing-source.height*.5)/source.focal;
    for(let i=0;i<source.cols;i++){
      const d=source.depth[j*source.cols+i];
      if(!d)continue;
      const rx=(4+i*source.spacing-source.width*.5)/source.focal;
      const z=R[2][0]*rx+R[2][1]*ry+R[2][2]+d*t[2];
      if(z<.2)continue;
      const u=Math.round((f*(R[0][0]*rx+R[0][1]*ry+R[0][2]+d*t[0])/z+w*.5-4)/spacing);
      const v=Math.round((f*(R[1][0]*rx+R[1][1]*ry+R[1][2]+d*t[1])/z+h*.5-4)/spacing);
      if(u<0||v<0||u>=cols||v>=rows)continue;
      const k=u+v*cols;
      const value=d/(z*scale);
      if(same)grid[k]=-value;
      else if(grid[k]>=0&&value>grid[k])grid[k]=value;
    }
  }
  return grid;
}

// Camera rotation alone gives no baseline. A repeated exposure from the
// same centre cannot corroborate the first one, even with a different index.
export function neighbours(target,fields){
  const {transform:o,focal:f}=target,list=[];
  for(const b of fields){
    if(b.index===target.index||!b.image||b.width!==target.width||b.height!==target.height||
      Math.abs(b.focal-f)>.001*f)continue;
    const {R,t}=relativeCamera(o,b.transform);
    const shift=f*Math.hypot(...t);
    if(R[2][2]<.48||shift<3||shift>f*.6)continue;
    const score=R[2][2]*Math.min(1,shift/12)*Math.min(1,36/shift);
    list.push({R,t,shift,score,b,image:b.image});
  }
  const selected=[];
  for(const v of list.sort((a,b)=>b.score-a.score)){
    const p=v.b.transform.offset;
    if(selected.some(({b:{transform:{offset:q}}})=>Math.hypot(p[0]-q[0],p[1]-q[1],p[2]-q[2])*f<2*o.scale))continue;
    selected.push(v);
    if(selected.length===8)break;
  }
  return selected;
}

// One robust Gauss-Newton update along the original camera ray. Eliminate
// local offset and gain from the photometric residual before solving for
// inverse depth. A weak gradient or a single baseline cannot move a point.
function refineRays(field,cameras,depth){
  const {cols,rows,spacing,width:w,height:h,focal:f,image:{gray}}=field;
  const seed={d:0,a:0,b:0},patch=new Float64Array(9);
  const next=depth.slice();
  for(let j=1;j<rows-1;j++)for(let i=1;i<cols-1;i++){
    const k=i+cols*j,d=depth[k];
    if(!d)continue;
    const dx=(depth[k+1]-depth[k-1])*.5,dy=(depth[k+cols]-depth[k-cols])*.5;
    if(Math.max(Math.abs(dx),Math.abs(dy))>.035*d)continue;
    seed.d=d;seed.a=dx/spacing;seed.b=dy/spacing;
    const x=4+i*spacing,y=4+j*spacing,rx=(x-w*.5)/f,ry=(y-h*.5)/f;
    let sum=0,sq=0,n=0;
    for(let v=-1;v<=1;v++)for(let u=-1;u<=1;u++){
      const c=patch[n++]=gray[x+2*u+(y+2*v)*w];
      sum+=c;sq+=c*c;
    }
    const variance=sq-sum*sum/9;
    if(variance<100)continue;
    let slope=0,normal=0,accepted=0,largest=0;
    for(const view of cameras){
      if(Math.abs(view.grid[k]-d)>.05*d||!project(view,rx,ry,seed,f,2))continue;
      const {du,dv,xx,xy,yx,yy,mx,my,image:{gray:g}}=view;
      const speed2=du*du+dv*dv;
      if(speed2*d*d<25||view.x<mx||view.x>=w-1-mx||view.y<my||view.y>=h-1-my)continue;
      let a=0,aa=0,b=0,bb=0,ab=0,ar=0,br=0,p=0;
      for(let v=-1;v<=1;v++)for(let u=-1;u<=1;u++){
        const px=view.x+xx*u+xy*v,py=view.y+yx*u+yy*v;
        const ix=px|0,iy=py|0,t=ix+w*iy,l=px-ix,r=py-iy;
        const base=g[t],gx=g[t+1]-base,gy=g[t+w]-base,cross=g[t+w+1]-base-gx-gy;
        const intensity=base+l*gx+r*(gy+l*cross);
        const derivative=(gx+cross*r)*du+(gy+cross*l)*dv;
        a+=intensity;aa+=intensity*intensity;ar+=intensity*patch[p];
        b+=derivative;bb+=derivative*derivative;br+=derivative*patch[p++];
        ab+=intensity*derivative;
      }
      aa-=a*a/9;ar-=a*sum/9;
      if(aa<80||ar<.88*Math.sqrt(aa*variance)||Math.abs(a-sum)>180)continue;
      ab-=a*b/9;bb-=b*b/9;br-=b*sum/9;
      const jac=bb-ab*ab/aa,rhs=br-ar*ab/aa;
      if(jac<speed2*16)continue;
      const update=rhs*aa/(jac*ar);
      if(Math.abs(update)>.04*d||update*update*speed2>1.44)continue;
      const weight=jac/aa/(1+speed2*update*update);
      slope+=weight*update;normal+=weight;accepted++;
      largest=Math.max(largest,speed2);
      if(accepted===4)break;
    }
    if(accepted>=2){
      const step=slope/normal;
      if(step*step*largest<.81)next[k]=d+.85*step;
    }
  }
  return next;
}

export function consensusDepth(target,fields){
  const {depth,cols,rows,spacing,width:w,height:h,focal:f,image:{gray}}=target;
  const cameras=neighbours(target,fields);
  if(cameras.length<2)return;
  for(const v of cameras)v.grid=projectField(v.b,target);
  const out=depth.slice(),seed={d:0,a:0,b:0};
  const patch=new Float64Array(25),pair=[null,null];
  const supported=new Float32Array(depth.length);
  function visible(x,y,d){
    const u=4+x*spacing,v=4+y*spacing,k=x+y*cols;
    const rx=(u-w*.5)/f,ry=(v-h*.5)/f,mid=gray[u+v*w];
    let matches=0,conflicts=0;
    for(const {grid,R,t,image} of cameras){
      if(grid[k]>1.075*d)continue;
      if(grid[k]&&grid[k]<.92*d){conflicts++;continue;}
      const z=R[2][0]*rx+R[2][1]*ry+R[2][2]+d*t[2];
      if(z<.25)continue;
      const a=Math.round(f*(R[0][0]*rx+R[0][1]*ry+R[0][2]+d*t[0])/z+w*.5);
      const b=Math.round(f*(R[1][0]*rx+R[1][1]*ry+R[1][2]+d*t[1])/z+h*.5);
      if(a<0||a>=w||b<0||b>=h)continue;
      if(Math.abs(image.gray[a+b*w]-mid)<14)matches++;
      else conflicts++;
    }
    return matches>=2&&matches>conflicts*1.5;
  }
  const votes=[],buf=new Float64Array(100);
  const local={...target,grid:depth};
  function confirm(x,y,guess,stride,search=false){
    const margin=2*stride;
    if(x<margin||x>=w-margin||y<margin||y>=h-margin)return 0;
    const rx=(x-w*.5)/f,ry=(y-h*.5)/f;
    let sum=0,sq=0,n=0;
    for(let j=-2;j<=2;j++)for(let i=-2;i<=2;i++){
      const c=patch[n++]=gray[x+i*stride+(y+j*stride)*w];
      sum+=c;sq+=c*c;
    }
    const variance=sq-sum*sum/25;
    if(variance<48)return 0;
    let first,second,quality=0,next=0;
    for(const v of votes){
      if(v.value&&Math.abs(v.value-guess.d)>.045*guess.d||!project(v,rx,ry,guess,f,stride))continue;
      const speed=Math.hypot(v.du,v.dv);
      // Back-project the proposed target depth. At long baselines even a
      // small relative discrepancy can shift the image by several pixels.
      if(speed*guess.d<3||v.value&&speed*Math.abs(v.value-guess.d)>1.55)continue;
      pair[0]=v;
      const s=agreement(pair,0,patch,sum,variance,1);
      if(s<.78)continue;
      if(s>quality){second=first;next=quality;first=v;quality=s;}
      else if(s>next){second=v;next=s;}
    }
    if(!second||quality+next<1.69)return 0;
    pair[0]=first;pair[1]=second;
    const speed=Math.max(Math.hypot(first.du,first.dv),Math.hypot(second.du,second.dv));
    const step=Math.min(.038*guess.d,.88/speed);
    const a=agreement(pair,-step,patch,sum,variance),b=agreement(pair,step,patch,sum,variance);
    const curvature=quality+next-a-b;
    if(curvature<.012||Math.max(a,b)>(quality+next)*.5+.012)return 0;
    if(search){
      // A fitted plane only proposes a depth. Recover a measurement only
      // with a distinct, bracketed peak in *two* other original photographs.
      if(a<0||b<0||next<.88||curvature<.028||quality+next<1.82)return 0;
      const offset=2.5/speed;
      if(offset>.28*guess.d||Math.max(agreement(pair,-offset,patch,sum,variance),
        agreement(pair,offset,patch,sum,variance))>(quality+next)*.5-.07)return 0;
    }
    if(a<0||b<0)return guess.d;
    return guess.d+step*Math.max(-.5,Math.min(.5,(b-a)*.5/curvature));
  }
  for(let y=0;y<rows;y++)for(let x=0;x<cols;x++){
    const k=x+cols*y;
    if(depth[k]){
      for(const v of cameras)if(Math.abs(v.grid[k]-depth[k])<.04*depth[k]){
        supported[k]=depth[k];break;
      }
      continue;
    }
    votes.length=0;
    for(const v of cameras)if(v.grid[k]){
      v.value=v.grid[k];votes.push(v);
    }
    if(votes.length<2)continue;
    // The largest compatible group wins. In a tie prefer the visible layer.
    let support=1,d=0;
    for(const a of votes){
      let sum=0,n=0;
      for(const b of votes)if(Math.abs(a.value-b.value)<.045*a.value){sum+=b.value;n++;}
      if(n>support||n===support&&sum>n*d){support=n;d=sum/n;}
    }
    if(support<2)continue;
    const u=4+x*spacing,v=4+y*spacing;
    const near=surfaceHint(local,gray,w,u,v,buf);
    seed.d=d;
    seed.a=seed.b=0;
    if(near&&Math.abs(d-near.d)<.04*d){
      seed.a=near.a;seed.b=near.b;seed.d=(near.d+d)*.5;
    }
    out[k]=confirm(u,v,seed,2)||confirm(u,v,seed,5)||confirm(u,v,seed,10);
    if(out[k])supported[k]=out[k];
    else if(visible(x,y,d))supported[k]=d;
  }
  // Test a rival foreground depth at the centre of an ambiguous patch.
  // Using the entire window here would reward the large background layer.
  function residual(x,y,d){
    const rx=(x-w*.5)/f,ry=(y-h*.5)/f,mid=gray[x+y*w];
    let cost=0,n=0;
    for(const {R,t,image} of cameras){
      const z=R[2][0]*rx+R[2][1]*ry+R[2][2]+d*t[2];
      if(z<.25)continue;
      const a=f*(R[0][0]*rx+R[0][1]*ry+R[0][2]+d*t[0])/z+w*.5;
      const b=f*(R[1][0]*rx+R[1][1]*ry+R[1][2]+d*t[1])/z+h*.5;
      if(a<0||a>=w-1||b<0||b>=h-1)continue;
      const i=a|0,j=b|0,k=i+w*j,g=image.gray;
      const l=g[k]+(g[k+1]-g[k])*(a-i),r=g[k+w]+(g[k+w+1]-g[k+w])*(a-i);
      cost+=Math.min(32,Math.abs(l+(r-l)*(b-j)-mid));n++;
    }
    return n>=2?cost/n:Infinity;
  }
  for(let y=0;y<rows;y++)for(let x=0;x<cols;x++){
    const k=y*cols+x,d=out[k];
    if(!d)continue;
    let closer=0,count=0;
    for(let v=Math.max(0,y-2);v<=Math.min(rows-1,y+2);v++)for(let u=Math.max(0,x-2);u<=Math.min(cols-1,x+2);u++){
      const z=out[v*cols+u];
      if(z>1.2*d){closer+=z;count++;}
    }
    if(count<3)continue;
    const a=4+x*spacing,b=4+y*spacing;
    const error=residual(a,b,d);
    if(error>5&&residual(a,b,closer/count)+3<error)out[k]=supported[k]=0;
  }
  const measured=refineRays(target,cameras,out);
  const surface=completePlanes(target,measured,supported,visible);
  const hint={...local,grid:surface};
  for(let y=2;y<rows-2;y++)for(let x=2;x<cols-2;x++){
    const k=x+cols*y;
    if(measured[k]||!surface[k])continue;
    const u=4+x*spacing,v=4+y*spacing;
    const plane=surfaceHint(hint,gray,w,u,v,buf);
    if(!plane)continue;
    votes.length=0;
    for(const camera of cameras){
      camera.value=camera.grid[k];
      votes.push(camera);
    }
    const z=confirm(u,v,plane,2,true)||confirm(u,v,plane,4,true);
    if(z)measured[k]=z;
  }
  for(let k=0;k<surface.length;k++)if(measured[k])surface[k]=measured[k];
  return {measured,surface};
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
  }).filter(b=>b.distance>.001&&b.R[2][2]>.35).sort((a,b)=>a.distance-b.distance)
    .filter((b,i,list)=>!list.slice(0,i).some(a=>{
      const p=a.transform.offset,q=b.transform.offset;
      return Math.hypot(p[0]-q[0],p[1]-q[1],p[2]-q[2])<origin.scale*Math.max(.001,b.distance*.01);
    })).slice(0,6);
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
