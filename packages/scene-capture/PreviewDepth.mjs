// Browser preview for overlapping views with translation in the image plane. The two baselines are unknown.
// Estimate their ratio from common tracks, then keep consistent disparities.
// This limited parallel-camera model never supplies a metric scale.
const median = values => values.sort((a,b) => a-b)[values.length >> 1];
const retry = 'No hay suficientes coincidencias. Añade una toma intermedia sin girar la cámara.';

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

// Estimate the dominant flow using a sparse grid. Search the whole 2D
// neighborhood first, then only along this direction for dense matches.
function baseline(a,b,w,h) {
  const shifts=[],horizontal=Math.floor(w*.25),vertical=Math.floor(h*.25);
  const stride=Math.max(9,Math.floor(Math.sqrt(w*h/90)));
  for(let y=6;y<h-6;y+=stride)for(let x=6;x<w-6;x+=stride){
    if(!textured(a,y*w+x,w))continue;
    const p=search(a,b,w,x,y,Math.max(3-x,-horizontal),Math.min(w-x-4,horizontal),
      Math.max(3-y,-vertical),Math.min(h-y-4,vertical));
    if(p)shifts.push(p);
  }
  if(shifts.length<7)return;
  const dx=median(shifts.map(p=>p.dx)),dy=median(shifts.map(p=>p.dy)),length=Math.hypot(dx,dy);
  if(length<1.9)return;
  const good=shifts.filter(p=>{
    const along=(p.dx*dx+p.dy*dy)/(length*length);
    return along>.2&&along<4&&Math.abs(p.dx*dy-p.dy*dx)<2.8*length;
  });
  if(good.length<Math.max(7,.52*shifts.length))return;
  return {dx,dy,length,gray:b,score:good.length*Math.min(1,length/6)};
}

function disparity(a,side,w,h,x,y) {
  const max=Math.ceil(Math.min(Math.max(w,h)*.31,side.length*3+3));
  const horizontal=Math.abs(side.dx)>=Math.abs(side.dy);
  const direction=Math.sign(horizontal?side.dx:side.dy);
  const slope=horizontal?side.dy/side.dx:side.dx/side.dy;
  const i=y*w+x;
  let best=Infinity,next=Infinity,dx=0,dy=0;
  for(let k=1;k<=max;k++){
    const d=direction*k,ortho=Math.round(d*slope);
    for(let offset=-2;offset<=2;offset++){
      const u=horizontal?d:ortho+offset,v=horizontal?ortho+offset:d;
      if(x+u<3||x+u>=w-3||y+v<3||y+v>=h-3)continue;
      const cost=difference(a,side.gray,i,i+u+v*w,w,next);
      const distant=Math.abs(u-dx)>1||Math.abs(v-dy)>1;
      if(cost<best){
        if(distant)next=best;
        best=cost;dx=u;dy=v;
      }else if(distant&&cost<next)next=cost;
    }
  }
  if(best>25*21||best>=.77*next)return;
  const j=i+dx+dy*w,step=horizontal?1:w;
  const lo=difference(a,side.gray,i,j-step,w,Infinity),hi=difference(a,side.gray,i,j+step,w,Infinity);
  const shift=(lo-hi)/(2*(lo+hi-2*best));
  if(Math.abs(shift)<.5){if(horizontal)dx+=shift;else dy+=shift;}
  const distance=(dx*side.dx+dy*side.dy)/side.length;
  if(distance>=1.5)return {distance,dx,dy};
}

export async function previewDepth(frames,signal,progress=()=>{},detail=false) {
  const {width:w,height:h}=frames[0]||{};
  if(!Number.isInteger(w)||!Number.isInteger(h)||Math.max(w,h)>384||Math.min(w,h)<80||
    frames.length<3||frames.length>9||frames.length%2===0||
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
  const second=candidates.find(p=>(p.dx*first.dx+p.dy*first.dy)<.65*p.length*first.length&&(p.index-mid)*(first.index-mid)<0);
  if(!second)throw Error(retry);
  const step=detail?2:Math.max(2,Math.ceil(Math.sqrt(w*h/19000))),border=5;
  const tracks=[],grid=new Int32Array(w*h);
  for(let y=border;y<h-border;y+=step) {
    if((y-border)%(step*6)===0){progress('Estimando profundidad',y,h);await pause();}
    for(let x=5;x<w-5;x+=step) {
      const i=y*w+x;
      if(!textured(center,i,w))continue;
      const a=disparity(center,first,w,h,x,y);
      if(!a)continue;
      const b=disparity(center,second,w,h,x,y);
      if(b)tracks.push({x,y,i,a:a.distance,b:b.distance,offsets:[a,b]});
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
  const points=[],focal=Math.max(w,h),tiles=new Uint16Array(24);
  for(const {x,y,i,z} of agreed){
    if(z<.22||z>3.5)continue;
    let support=0;
    for(let v=-step;v<=step;v+=step)for(let u=-step;u<=step;u+=step){
      const t=agreed[grid[i+v*w+u]-1];
      if(t&&Math.abs(t.z-z)<z*.13)support++;
    }
    if(support<3)continue;
    tiles[Math.floor(6*x/w)+6*Math.floor(4*y/h)]++;
    points.push({x:(x-w/2)*z/focal,y:(h/2-y)*z/focal,z:-z,r:data[4*i],g:data[4*i+1],b:data[4*i+2]});
  }
  if(points.length<60||tiles.filter(n=>n>=3).length<4)throw Error(retry);
  // The same physical baseline is observed in reverse by the next window.
  // Carry its image-plane translation in the local, unscaled camera frame.
  const offset=i=>({
    x:-median(agreed.map(p=>p.offsets[i].dx*p.z))/focal,
    y:median(agreed.map(p=>p.offsets[i].dy*p.z))/focal
  });
  const before=first.index<mid?0:1;
  return {points,tiles,spacing:step,width:w,height:h,before:offset(before),after:offset(1-before),
    views:[first.index,mid,second.index].sort((a,b)=>a-b)};
}

export function previewPly(points,count=points.length,tracked=false) {
  const header='ply\nformat binary_little_endian 1.0\ncomment SMART-TWIN '+(tracked?'XR depth estimate - metres - not surveyed':'uncalibrated preview - relative units')+'\n'+
    'element vertex '+count+'\nproperty float x\nproperty float y\nproperty float z\n'+
    'property uchar red\nproperty uchar green\nproperty uchar blue\nend_header\n';
  const data=new DataView(new ArrayBuffer(count*15));
  let offset=0;
  for(const p of points){
    for(const coord of [p.x,p.y,p.z]){data.setFloat32(offset,coord,true);offset+=4;}
    for(const color of [p.r,p.g,p.b])data.setUint8(offset++,color);
  }
  return new Blob([header,data.buffer],{type:'application/octet-stream'});
}
