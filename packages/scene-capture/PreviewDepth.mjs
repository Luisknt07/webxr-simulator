// Browser preview for a short lateral sweep. The two baselines are unknown.
// Estimate their ratio from common tracks, then keep consistent disparities.
// This limited parallel-camera model never supplies a metric scale.
const median = values => values.sort((a,b) => a-b)[values.length >> 1];
const retry = 'No hay suficientes coincidencias. Toma cinco fotos de objetos con textura, dando pasos pequeños hacia un lado sin girar la cámara.';

function luminance({width,height,data}) {
  const gray = new Uint8Array(width*height);
  for(let i=0;i<gray.length;i++)gray[i]=(data[4*i]+2*data[4*i+1]+data[4*i+2])>>2;
  return gray;
}

// Compare patches at full preview resolution. Test the strongest samples
// first and stop as soon as the runner-up cannot be improved.
function difference(a,b,i,j,w,limit) {
  let cost=0;
  for(let r=-2*w;r<=2*w;r+=w) {
    const p=i+r,q=j+r;
    cost+=Math.abs(a[p]-b[q])+Math.abs(a[p-2]-b[q-2])+Math.abs(a[p+2]-b[q+2])
      +Math.abs(a[p-1]-b[q-1])+Math.abs(a[p+1]-b[q+1]);
    if(cost>=limit)break;
  }
  return cost;
}
function textured(a,i,w) {
  const x=Math.abs(a[i-2]-a[i+2])+Math.abs(a[i-w-1]-a[i-w+1])+Math.abs(a[i+w-1]-a[i+w+1]);
  return x>22;
}
function search(a,b,w,x,y,left,right,top,bottom) {
  let best=Infinity,next=Infinity,dx=0,dy=0;
  const i=y*w+x;
  for(let v=top;v<=bottom;v++) {
    for(let u=left;u<=right;u++) {
      const cost=difference(a,b,i,i+u+v*w,w,next);
      if(cost<best) {
        if(Math.abs(u-dx)>1||Math.abs(v-dy)>1)next=best;
        best=cost;dx=u;dy=v;
      }else if(cost<next&&(Math.abs(u-dx)>1||Math.abs(v-dy)>1))next=cost;
    }
  }
  if(best>25*21||best>=.76*next)return;
  const j=i+dx+dy*w;
  const lo=difference(a,b,i,j-1,w,Infinity),hi=difference(a,b,i,j+1,w,Infinity);
  const offset=(lo-hi)/(2*(lo+hi-2*best));
  return {dx:dx+(Math.abs(offset)<.5?offset:0),dy};
}

function baseline(a,b,w,h) {
  const shifts=[],horizontal=Math.floor(w*.27),vertical=Math.min(12,Math.round(h*.045));
  const stride=Math.max(8,Math.floor(Math.sqrt(w*h/170)));
  for(let y=vertical+4;y<h-vertical-4;y+=stride) {
    for(let x=6;x<w-6;x+=stride) {
      if(!textured(a,y*w+x,w))continue;
      const p=search(a,b,w,x,y,Math.max(3-x,-horizontal),Math.min(w-x-4,horizontal),-vertical,vertical);
      if(p)shifts.push(p);
    }
  }
  if(shifts.length<10)return;
  const dx=median(shifts.map(p=>p.dx)),dy=median(shifts.map(p=>p.dy));
  if(Math.abs(dx)<2.4||Math.abs(dy)>Math.max(3,Math.abs(dx)*.55))return;
  const good=shifts.filter(p=>Math.abs(p.dy-dy)<=2&&p.dx/dx>.25&&p.dx/dx<3.5);
  if(good.length<Math.max(10,.54*shifts.length))return;
  return {dx,dy,gray:b,score:good.length*Math.min(1,Math.abs(dx)/7)};
}

function disparity(a,side,w,x,y) {
  const max=Math.ceil(Math.min(w*.29,Math.abs(side.dx)*3+3));
  const left=Math.max(3-x,side.dx>0?1:-max),right=Math.min(w-x-4,side.dx>0?max:-1);
  if(left>=right)return;
  const p=search(a,side.gray,w,x,y,left,right,side.dy-2,side.dy+2);
  if(p&&Math.abs(p.dx)>=1.5)return Math.abs(p.dx);
}

export async function previewDepth(frames,signal,progress=()=>{}) {
  const {width:w,height:h}=frames[0]||{};
  if(!Number.isInteger(w)||!Number.isInteger(h)||Math.max(w,h)>384||Math.min(w,h)<80||
    frames.length<5||frames.length>9||frames.length%2===0||
    frames.some(f=>f.width!==w||f.height!==h||f.data?.length!==4*w*h))
    throw Error('Mantén el mismo encuadre, formato y orientación en todas las tomas.');
  const mid=frames.length>>1,data=frames[mid].data,center=luminance(frames[mid]);
  async function pause(){
    signal.throwIfAborted();
    await new Promise(resolve=>setTimeout(resolve,0));
    signal.throwIfAborted();
  }
  const candidates=[];
  for(let i=0;i<frames.length;i++) {
    if(i===mid)continue;
    progress('Comparando vistas',i<mid?i+1:i,frames.length-1);
    await pause();
    const side=baseline(center,luminance(frames[i]),w,h);
    if(side)candidates.push({...side,index:i});
  }
  candidates.sort((a,b)=>b.score-a.score);
  const first=candidates[0];
  const second=candidates.find(p=>p.dx*first.dx<0&&(p.index-mid)*(first.index-mid)<0);
  if(!second)throw Error(retry);
  const step=Math.max(2,Math.ceil(Math.sqrt(w*h/19000))),border=4+Math.max(Math.abs(first.dy),Math.abs(second.dy));
  const tracks=[],grid=new Int32Array(w*h);
  for(let y=border;y<h-border;y+=step) {
    if((y-border)%(step*6)===0){progress('Estimando profundidad',y,h);await pause();}
    for(let x=5;x<w-5;x+=step) {
      const i=y*w+x;
      if(!textured(center,i,w))continue;
      const a=disparity(center,first,w,x,y);
      if(!a)continue;
      const b=disparity(center,second,w,x,y);
      if(b)tracks.push({x,y,i,a,b});
    }
  }
  if(tracks.length<80)throw Error(retry);
  const ratio=median(tracks.map(p=>p.a/p.b));
  const agreed=tracks.filter(p=>Math.abs(p.a-p.b*ratio)<Math.max(.9,.115*p.a));
  if(agreed.length<Math.max(80,.42*tracks.length))throw Error(retry);
  const middle=median(agreed.map(p=>p.a));
  for(const [index,p] of agreed.entries()){
    p.z=2*middle/(p.a+p.b*ratio);
    grid[p.i]=index+1;
  }
  // Suppress isolated matches and very distant, unstable intersections.
  const points=[],focal=Math.max(w,h),tiles=new Set();
  for(const {x,y,i,z} of agreed){
    if(z<.22||z>3.5)continue;
    let support=0;
    for(let v=-step;v<=step;v+=step)for(let u=-step;u<=step;u+=step){
      const t=agreed[grid[i+v*w+u]-1];
      if(t&&Math.abs(t.z-z)<z*.13)support++;
    }
    if(support<3)continue;
    tiles.add(Math.floor(6*x/w)+6*Math.floor(4*y/h));
    points.push({x:(x-w/2)*z/focal,y:(h/2-y)*z/focal,z:-z,r:data[4*i],g:data[4*i+1],b:data[4*i+2]});
  }
  if(points.length<60||tiles.size<4)throw Error(retry);
  return {points,views:[first.index,mid,second.index].sort((a,b)=>a-b)};
}

export function previewPly(points) {
  const header='ply\nformat binary_little_endian 1.0\ncomment SMART-TWIN uncalibrated preview - relative units\n'+
    'element vertex '+points.length+'\nproperty float x\nproperty float y\nproperty float z\n'+
    'property uchar red\nproperty uchar green\nproperty uchar blue\nend_header\n';
  const data=new DataView(new ArrayBuffer(points.length*15));
  let offset=0;
  for(const p of points){
    for(const coord of [p.x,p.y,p.z]){data.setFloat32(offset,coord,true);offset+=4;}
    for(const color of [p.r,p.g,p.b])data.setUint8(offset++,color);
  }
  return new Blob([header,data.buffer],{type:'application/octet-stream'});
}
