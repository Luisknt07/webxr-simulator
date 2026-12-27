// Polar stereo around the line between the two camera centres. For every
// longitude about that line a match must lie on the same row, farther from
// the forward pole in B than in A. No equirectangular seam in the search.
const pi=Math.PI,clamp=(v,a,b)=>Math.min(b,Math.max(a,v));
const dot=(p,q)=>p[0]*q[0]+p[1]*q[1]+p[2]*q[2];
const cross=([a,b,c],[x,y,z])=>[b*z-c*y,c*x-a*z,a*y-b*x];

function rectify(photo,axes,w,h,usePrior){
  const {pixels,width,grid,scale,right,up}=photo,height=width/2;
  const transform=axes.map(v=>[dot(right,v),dot(up,v),dot(cross(up,right),v)]);
  const luma=new Uint8Array(w*h),prior=usePrior?new Float32Array(w*h):null;
  const sin=new Float64Array(w),cos=new Float64Array(w);
  for(let x=0;x<w;x++){
    sin[x]=Math.sin(pi*(x+.5)/w);cos[x]=Math.cos(pi*(x+.5)/w);
  }
  for(let y=0;y<h;y++){
    const angle=2*pi*((y+.5)/h-.5),a=Math.cos(angle),b=Math.sin(angle);
    const z=transform[2],t=transform[0].map((v,i)=>v*a+transform[1][i]*b);
    for(let x=0;x<w;x++){
      const c=cos[x],s=sin[x],i=y*w+x;
      const u=.5+Math.atan2(c*z[0]+s*t[0],c*z[2]+s*t[2])/(2*pi);
      const v=.5-Math.asin(clamp(c*z[1]+s*t[1],-1,1))/pi;
      const fx=u*width-.5,fy=clamp(v*height-.5,0,height-1);
      const lx=Math.floor(fx),ly=Math.floor(fy),xx=(lx+width)%width;
      const j=ly*width+xx,r=xx===width-1?1-width:1,d=ly<height-1?width:0;
      const dx=fx-lx,dy=fy-ly;
      luma[i]=Math.round((1-dy)*(pixels[j]*(1-dx)+pixels[j+r]*dx)+dy*(pixels[j+d]*(1-dx)+pixels[j+d+r]*dx));
      if(!prior)continue;
      // Use Studio's calibrated radial distances as a soft prior in
      // featureless regions. The WebGL texture is bottom-up.
      const cell=(31-Math.min(31,Math.floor(v*32)))*64+(Math.floor(u*64)%64);
      const shift=scale*2**((128-grid[cell])/40);
      prior[i]=w/pi*Math.atan2(s*shift,1-c*shift);
    }
  }
  const gradient=new Int16Array(w*h);
  let textured=0;
  for(let i=1;i<gradient.length-1;i++){
    gradient[i]=clamp(luma[i+1]-luma[i-1],-60,60);
    if(Math.abs(gradient[i])>=4)textured++;
  }
  if(textured>w*h*.04)return {luma,gradient,prior};
}

// Accumulate truncated luminance and derivative differences in a narrow
// window. Rolling rows keep memory independent of the disparity volume.
// Two scan directions penalize isolated matches without averaging across
// strong contours. All costs are bounded, including out-of-image samples.
function match(A,B,w,h,n){
  const span=w*n,strip=new Int16Array(span*3),vertical=new Int16Array(span);
  const row=new Int16Array(span),prev=new Int16Array(n),current=new Int16Array(n);
  const result=new Float32Array(w*h),samples=new Int16Array(w),owner=new Int16Array(w);
  let filled=0;
  for(let line=-1;line<=h;line++){
    const start=((line+h)%h)*w,slot=((line+1)%3)*span;
    for(let x=0,i=0;x<w;x++){
      const k=start+x,p=A.luma[k],g=A.gradient[k];
      for(let q=0;q<n;q++,i++){
        const j=k+q,cost=x+q>=w?128:Math.min(36,Math.abs(p-B.luma[j]))+Math.min(32,Math.abs(g-B.gradient[j]));
        vertical[i]+=cost-strip[slot+i];strip[slot+i]=cost;
      }
    }
    if(line<1)continue;
    const base=(line-1)*w;
    for(let x=0,i=0;x<w;x++){
      const prior=A.prior[base+x];
      const upper=base?result[base+x-w]:0;
      const similar=upper>0&&Math.abs(A.luma[base+x]-A.luma[base+x-w])<14;
      for(let q=0;q<n;q++,i++){
        row[i]=vertical[i]+(x?vertical[i-n]:0)+(x<w-1?vertical[i+n]:0)+Math.min(60,Math.abs(q-prior)*2.5)+
          (similar?Math.min(35,Math.abs(q-upper)*12):0);
      }
    }
    for(const sign of [1,-1]){
      prev.fill(0);
      for(let x=sign===1?0:w-1;x>=0&&x<w;x+=sign){
        const offset=x*n;
        const edge=Math.abs(A.luma[base+x]-A.luma[base+x-sign]);
        const limit=edge>16?42:115;
        let best=32767;
        for(let q=0;q<n;q++){
          const penalty=Math.min(prev[q],q?prev[q-1]+15:limit,q<n-1?prev[q+1]+15:limit,limit);
          const c=row[offset+q]+=penalty;
          current[q]=c;if(c<best)best=c;
        }
        for(let q=0;q<n;q++)prev[q]=current[q]-best;
      }
    }
    samples.fill(32767);
    for(let x=0;x<w;x++){
      const off=x*n;
      let best=0;
      for(let q=0;q<n&&x+q<w;q++){
        const c=row[off+q];
        if(c<row[off+best])best=q;
        if(c<samples[x+q]){owner[x+q]=x;samples[x+q]=c;}
      }
      result[base+x]=best;
    }
    for(let x=0;x<w;x++){
      const i=base+x,q=result[i],k=x*n+q,best=row[k];
      // Reciprocal winner test, then subpixel refinement.
      if(q<1||q>=n-1||x+q>=w-1||best>324||Math.abs(owner[x+q]-x)>1){result[i]=0;continue;}
      const l=row[k-1],r=row[k+1],curvature=l+r-2*best;
      const d=q+(l-r)/Math.max(2,2*curvature);
      if(curvature<6&&Math.abs(d-A.prior[i])>2){result[i]=0;continue;}
      result[i]=d;filled++;
    }
  }
  return filled>w*h*.14?result:null;
}

// Forward-project subpixel correspondences to intermediate eye positions.
// Store baseline / range there, so every rendered ray can address both
// source images at the same 3D location. Prefer foreground at collisions.
function layers(shift,w,h){
  const data=new Uint8Array(4*w*h),row=new Float32Array(w),scratch=new Float32Array(w*h);
  for(let channel=0;channel<3;channel++){
    const progress=(channel+1)*.25;
    for(let y=0;y<h;y++){
      row.fill(0);
      for(let x=0;x<w;x++){
        const d=shift[y*w+x];
        if(!d)continue;
        const theta=(x+.5)*pi/w,angle=d*pi/w;
        const distance=Math.sin(theta+angle)/Math.sin(angle);
        const across=distance*Math.sin(theta),along=distance*Math.cos(theta)-progress;
        const dest=Math.floor(w/pi*Math.atan2(across,along));
        if(dest>=w)continue;
        const inverse=1/Math.sqrt(across*across+along*along);
        if(inverse<.85&&row[dest]<inverse)row[dest]=inverse;
      }
      // Disocclusions between two surfaces normally reveal the farther one.
      // Leave wide or one-sided gaps for Studio's radial fallback.
      let last=-1;
      for(let x=0;x<w;x++)if(row[x]){
        if(last>=0&&x-last<=w*.055&&x>last+1){
          row.fill(Math.min(row[x],row[last]),last+1,x);
        }
        last=x;
      }
      scratch.set(row,y*w);
    }
    const values=new Float32Array(25);
    for(let y=0;y<h;y++)for(let x=2;x<w-2;x++){
      let count=0;
      for(let j=-2;j<=2;j++){
        const k=((y+h+j)%h)*w+x;
        for(let i=k-2;i<=k+2;i++){
          const v=scratch[i];
          if(v>0){
            let q=count++;
            while(q&&values[q-1]>v){values[q]=values[q-1];q--;}
            values[q]=v;
          }
        }
      }
      const off=4*(y*w+x);
      if(count>=9){
        const mid=values[count>>1],range=Math.max(.014,mid*.12);
        let sum=0,total=0;
        for(let j=0;j<count;j++)if(Math.abs(values[j]-mid)<range){sum+=values[j];total++;}
        const value=sum/total;
        data[off+channel]=Math.max(1,Math.round(300*value));
        data[off+3]++;
      }
    }
  }
  for(let k=0;k<data.length;k+=4){
    if(data[k+3]===3)data[k+3]=255;
    else data.fill(0,k,k+4);
  }
  return data;
}

export function matchSpheres({a,b,axis,compact}){
  if(!(a.scale>0&&a.scale<.8&&b.scale>0&&b.scale<.8))return;
  const side=cross(Math.abs(axis[1])<.8?[0,1,0]:[1,0,0],axis);
  const length=Math.hypot(...side);
  if(!(length>.5))return;
  const u=side.map(x=>x/length),v=cross(axis,u),axes=[u,v,axis];
  const w=compact?192:320,h=compact?320:512;
  const n=Math.ceil(w*Math.min(.23,.075+.50*Math.max(a.scale,b.scale)));
  const first=rectify(a,axes,w,h,true),second=rectify(b,axes,w,h,false);
  if(!first||!second)return;
  const disparities=match(first,second,w,h,n);
  if(!disparities)return;
  return {data:layers(disparities,w,h),axes,w,h};
}

// Each station supplies one bounded, read-only luminance thumbnail.
// A missing or tainted canvas simply disables the optional stereo match.
export function stereoInput(image,photo,baseline,compact){
  const width=compact?640:1024,height=width/2;
  const canvas=new OffscreenCanvas(width,height);
  const ctx=canvas.getContext('2d',{willReadFrequently:true});
  ctx.drawImage(image,0,0,width,height);
  const {data}=ctx.getImageData(0,0,width,height);
  const pixels=new Uint8Array(width*height);
  for(let i=0;i<pixels.length;i++){
    pixels[i]=(77*data[4*i]+150*data[4*i+1]+29*data[4*i+2])>>8;
  }
  const {depth,right,up}=photo;
  const grid=Uint8Array.from(atob(depth.grid),ch=>ch.charCodeAt(0));
  return {pixels,width,grid,right,up,scale:baseline/depth.radius};
}
