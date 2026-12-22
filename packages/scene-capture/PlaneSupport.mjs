// A plane in camera space has affine inverse depth on the image plane.
// Work on compact cells with cross-view support. Never feed a fitted value
// back into the observations, visibility tests or the next plane fit.
const tile=6;
function cells(field,supported){
  const {cols,rows,rgb}=field,wide=Math.ceil(cols/tile),high=Math.ceil(rows/tile);
  const bins=new Array(wide*high);
  for(let y=0;y<rows;y++)for(let x=0;x<cols;x++){
    const k=x+y*cols,d=supported[k];
    if(!d)continue;
    const i=Math.floor(x/tile)+wide*Math.floor(y/tile);
    (bins[i]??=[]).push(k);
  }
  const samples=bins.map(indices=>{
    if(indices.length<5)return;
    indices.sort((a,b)=>supported[a]-supported[b]);
    const k=indices[indices.length>>1],d=supported[k];
    if(supported[indices[Math.floor(indices.length*.8)]]-supported[indices[Math.floor(indices.length*.2)]]>.083*d)return;
    return {x:k%cols,y:Math.floor(k/cols),d,r:rgb[3*k],g:rgb[3*k+1],b:rgb[3*k+2]};
  });
  return {samples,wide,high};
}

// Deterministic local RANSAC followed by least squares on the winning layer.
// Check the distribution around the proposed patch as well as the residual.
// A line on a doorway or the edge of a tabletop cannot support a plane.
function fit(points,x,y,span){
  const n=points.length;
  if(n<8)return;
  let best=0,model;
  for(let k=0;k<32;k++){
    const p=points[(k*19+3)%n],q=points[(k*7+1)%n],r=points[(k*13+Math.floor(n/2))%n];
    const a=q.x-p.x,b=q.y-p.y,c=r.x-p.x,d=r.y-p.y,det=a*d-b*c;
    if(Math.abs(det)<span*span*.055)continue;
    const u=((q.d-p.d)*d-(r.d-p.d)*b)/det,v=(a*(r.d-p.d)-c*(q.d-p.d))/det;
    const z=p.d+u*(x-p.x)+v*(y-p.y);
    if(!(z>0)||(u*u+v*v)*tile*tile>(.115*z)**2)continue;
    let score=0;
    for(const t of points){
      const e=(z+u*(t.x-x)+v*(t.y-y)-t.d)/t.d;
      if(Math.abs(e)<.044)score+=1-400*e*e;
    }
    if(score>best){best=score;model={u,v,z};}
  }
  if(best<Math.max(6,n*.54))return;
  let sx=0,sy=0,sz=0,xx=0,xy=0,yy=0,xz=0,yz=0,m=0;
  let left=0,top=0,right=0,bottom=0;
  for(const t of points){
    const a=t.x-x,b=t.y-y;
    if(Math.abs(model.z+a*model.u+b*model.v-t.d)>.04*t.d)continue;
    left=Math.min(a,left);right=Math.max(a,right);
    top=Math.min(b,top);bottom=Math.max(b,bottom);
    sx+=a;sy+=b;sz+=t.d;xx+=a*a;xy+=a*b;yy+=b*b;xz+=a*t.d;yz+=b*t.d;m++;
  }
  if(m<7||right-left<span*.56||bottom-top<span*.56)return;
  xx-=sx*sx/m;yy-=sy*sy/m;xy-=sx*sy/m;xz-=sx*sz/m;yz-=sy*sz/m;
  const det=xx*yy-xy*xy;
  if(det<=.035*(xx+yy)**2)return;
  // Leverage limits extrapolation far outside the measured footprint.
  const leverage=(yy*sx*sx-2*xy*sx*sy+xx*sy*sy)/(m*m*det);
  if(leverage>2.6||Math.abs(sx)+Math.abs(sy)>m*span*1.14)return;
  const u=(xz*yy-yz*xy)/det,v=(yz*xx-xz*xy)/det,z=(sz-sx*u-sy*v)/m;
  return {u,v,z};
}

export function completePlanes(field,measured,supported,visible){
  const {cols,rows,rgb}=field;
  const {wide,high,samples}=cells(field,supported);
  const result=measured.slice(),points=[];
  for(let j=0;j<high;j++)for(let i=0;i<wide;i++){
    const x=Math.min(cols-1,i*tile+3),y=Math.min(rows-1,j*tile+3);
    let n=0,r=0,g=0,b=0;
    for(let v=j*tile;v<Math.min(rows,(j+1)*tile);v++)for(let u=i*tile;u<Math.min(cols,(i+1)*tile);u++){
      const k=u+v*cols;
      if(measured[k])continue;
      if(supported[k]){result[k]=supported[k];continue;}
      r+=rgb[3*k];g+=rgb[3*k+1];b+=rgb[3*k+2];n++;
    }
    if(!n)continue;
    r/=n;g/=n;b/=n;
    for(const radius of [2,4,8,14]){
      points.length=0;
      const step=radius>8?2:1;
      for(let v=Math.max(0,j-radius);v<=Math.min(high-1,j+radius);v+=step){
        for(let u=Math.max(0,i-radius);u<=Math.min(wide-1,i+radius);u+=step){
          const p=samples[u+v*wide];
          if(p&&Math.max(Math.abs(p.r-r),Math.abs(p.g-g),Math.abs(p.b-b))<=30)points.push(p);
        }
      }
      const plane=fit(points,x,y,radius*tile);
      if(!plane)continue;
      for(let v=j*tile;v<Math.min(rows,(j+1)*tile);v++)for(let u=i*tile;u<Math.min(cols,(i+1)*tile);u++){
        const k=u+v*cols;
        if(result[k]||Math.max(Math.abs(rgb[3*k]-r),Math.abs(rgb[3*k+1]-g),Math.abs(rgb[3*k+2]-b))>21)continue;
        const d=plane.z+plane.u*(u-x)+plane.v*(v-y);
        if(d>0&&visible(u,v,d))result[k]=d;
      }
      break;
    }
  }
  return result;
}
