// Progressive point rasterizer. A depth buffer keeps the closest surface
// visible without sorting hundreds of thousands of objects on the UI thread.
// Keep it independent of the XR WebGL layer, including on low-memory devices.
function bounds(map,path=[]){
  const n=map.size??map.count,coords=[[],[],[]];
  const step=Math.ceil(n/1024);
  for(let i=0;i<n;i+=step)for(let j=0;j<3;j++)coords[j].push(map.positions[3*i+j]);
  for(const {x,y,z} of path){coords[0].push(x);coords[1].push(y);coords[2].push(z);}
  let span=.05;
  const center=coords.map(v=>{
    v.sort((a,b)=>a-b);
    const edge=path.length?0:Math.floor(v.length*.02);
    const lo=v[edge],hi=v[v.length-1-edge];
    span=Math.max(span,hi-lo);
    return (lo+hi)/2;
  });
  return {center,span};
}

export function pointView(canvas){
  const context=canvas.getContext('2d',{alpha:false});
  let world,map,frame,focus,image,depth,zoom=1,yaw=0,pitch=0,request,disposed;
  let mode='rgb',path=[],weights,idle,interacting=false;
  const touch=new Map();
  function redraw(){
    if(!request&&!disposed)request=requestAnimationFrame(draw);
  }
  function move(){
    interacting=true;clearTimeout(idle);
    idle=setTimeout(()=>{interacting=false;redraw();},105);
    redraw();
  }
  function draw(){
    request=0;
    if(!map||disposed||!canvas.clientWidth||!canvas.clientHeight)return;
    const ratio=Math.min(2,devicePixelRatio||1,Math.sqrt(900000/(canvas.clientWidth*canvas.clientHeight)));
    const w=Math.max(1,Math.round(canvas.clientWidth*ratio)),h=Math.max(1,Math.round(canvas.clientHeight*ratio));
    if(!image||image.width!==w||image.height!==h){
      canvas.width=w;canvas.height=h;
      image=context.createImageData(w,h);
      depth=new Float32Array(w*h);weights=null;
    }
    const n=map.size??map.count,vertices=map.positions,c=map.rgb,out=image.data;
    depth.fill(Infinity);
    for(let k=0;k<out.length;k+=4){out[k]=7;out[k+1]=20;out[k+2]=28;out[k+3]=255;}
    const [mx,my,mz]=world?.eye||focus.center;
    const matrix=world?.view;
    const aligned=frame&&mode!=='path';
    const distance=aligned?1:focus.span*1.55;
    const focal=world?world.projection[1]*h*.5:zoom*(aligned?frame.focal*Math.min(w/frame.width,h/frame.height):Math.min(w,h)*1.25);
    const cy=Math.cos(yaw),sy=Math.sin(yaw),cp=Math.cos(pitch),sp=Math.sin(pitch);
    const radius=world?Math.min(5,Math.ceil(1.6*ratio)):Math.max(1,Math.min(5,Math.ceil(zoom*(aligned?focal/zoom*(frame.spacing||2)/frame.focal*.63:Math.min(w,h)/Math.sqrt(Math.max(6000,n))*.8))));
    // Subpixel footprints soften the outlines of individual points. Only
    // blend nearby depths and leave the mesh, PLY and evidence untouched.
    const smooth=mode==='rgb'&&!interacting&&!world?.moving;
    if(smooth)weights??=new Float32Array(w*h);
    const stride=interacting||world?.moving?Math.max(1,Math.ceil(n/90000)):1;
    const support=(radius+.6)**2;
    for(let i=0;i<3*n;i+=3*stride){
      const x=vertices[i]-mx,y=vertices[i+1]-my,z=vertices[i+2]-mz;
      const u=matrix?x*matrix[0]+y*matrix[3]+z*matrix[6]:cy*x+sy*z;
      const v=matrix?x*matrix[2]+y*matrix[5]+z*matrix[8]:cy*z-sy*x;
      const d=matrix?-v:distance-cp*v-sp*y;
      if(d<(matrix?world.scale*.012:distance*.04))continue;
      const px=w*.5+focal*u/d,py=h*.5-focal*(matrix?x*matrix[1]+y*matrix[4]+z*matrix[7]:cp*y-sp*v)/d;
      const a=Math.round(px),b=Math.round(py);
      if(a<0||b<0||a>=w||b>=h)continue;
      const t=mode==='depth'?Math.min(1,Math.max(0,.5-z/focus.span)):-1;
      const hits=mode==='support'?map.weights[i/3]:0;
      const red=hits?(hits===1?248:55):t<0?c[i]:255*(1-t),green=hits?(hits===1?137:225):t<0?c[i+1]:225-210*Math.abs(t-.5),blue=hits?(hits===1?45:164):t<0?c[i+2]:255*t;
      for(let j=Math.max(-radius,-b);j<=Math.min(radius,h-1-b);j++){
        const r=Math.floor(Math.sqrt(radius*radius-j*j));
        for(let l=Math.max(-r,-a);l<=Math.min(r,w-1-a);l++){
          const q=a+l+(j+b)*w;
          if(smooth){
            if(d>depth[q]*1.008)continue;
            const falloff=1-((a+l-px)**2+(b+j-py)**2)/support;
            if(falloff<=0)continue;
            const weight=falloff**3;
            if(depth[q]<=d*1.008){
              const alpha=weight/(weights[q]+=weight);
              const k=4*q;
              out[k]+=alpha*(red-out[k]);out[k+1]+=alpha*(green-out[k+1]);out[k+2]+=alpha*(blue-out[k+2]);
              depth[q]=Math.min(depth[q],d);
              continue;
            }
            weights[q]=weight;
          }else if(depth[q]<=d)continue;
          depth[q]=d;
          out[q*4]=red;out[q*4+1]=green;out[q*4+2]=blue;
        }
      }
    }
    context.putImageData(image,0,0);
    if(mode==='path'&&path.length){
      const centers=path.map(p=>{
        const x=p.x-mx,y=p.y-my,z=p.z-mz,v=cy*z-sy*x;
        const k=focal/(distance-cp*v-sp*y);
        return [w/2+k*(cy*x+sy*z),h/2-k*(cp*y-sp*v)];
      });
      context.beginPath();
      for(const xy of centers)context.lineTo(...xy);
      context.lineWidth=4*ratio;context.strokeStyle='#051920';context.stroke();
      context.lineWidth=2*ratio;context.strokeStyle='#ffcb72';context.stroke();
      for(const [i,xy] of centers.entries()){
        context.beginPath();context.arc(...xy,ratio*(i&&i<centers.length-1?3:6),0,Math.PI*2);
        context.fillStyle=i?'#ffcb72':'#6bfbd1';context.fill();
        context.strokeStyle='#102633';context.stroke();
      }
    }
  }
  const resize=new ResizeObserver(redraw);
  resize.observe(canvas);
  function reset(){
    const trace=mode==='path';
    if(map)focus=frame&&!trace?{center:[0,0,-1],span:1}:bounds(map,trace?path:[]);
    yaw=trace?-.35:0;pitch=trace?.4:0;zoom=1;redraw();
  }
  function scale(factor){zoom=Math.min(6,Math.max(.26,zoom*factor));move();}
  const gap=()=>{const [a,b]=touch.values();return Math.hypot(a[0]-b[0],a[1]-b[1]);};
  canvas.onwheel=e=>{if(world)return;e.preventDefault();scale(e.deltaY<0?1.15:1/1.15);};
  canvas.onpointerdown=e=>{
    if(world)return;
    canvas.setPointerCapture(e.pointerId);touch.set(e.pointerId,[e.clientX,e.clientY]);
  };
  canvas.onpointermove=e=>{
    const prev=touch.get(e.pointerId);
    if(!prev)return;
    const d=touch.size===2?gap():0;
    touch.set(e.pointerId,[e.clientX,e.clientY]);
    if(d>4){scale(gap()/d);return;}
    yaw+=(e.clientX-prev[0])*3/canvas.clientWidth;
    pitch=Math.min(1.55,Math.max(-1.55,pitch+(e.clientY-prev[1])*3/canvas.clientHeight));
    move();
  };
  canvas.onpointerup=canvas.onpointercancel=canvas.onlostpointercapture=e=>touch.delete(e.pointerId);
  return {navigate(state){world=state;redraw();},set(value,camera,display='rgb',track=[]){
    if(!(value?.size??value?.count)){map=null;return;}
    if(camera?.transform?.offset){
      const {offset,basis,scale}=camera.transform,source=value.positions;
      const positions=new Float32Array(3*(value.size??value.count));
      for(let k=0;k<positions.length;k+=3){
        const x=source[k]-offset[0],y=source[k+1]-offset[1],z=source[k+2]-offset[2];
        for(let j=0;j<3;j++)positions[k+j]=(x*basis[0][j]+y*basis[1][j]+z*basis[2][j])/scale;
      }
      value={...value,positions};
    }
    const changed=map!==value||mode!==display||!!camera?.focal!==!!frame;
    mode=display;path=track;
    map=value;frame=camera?.focal?camera:null;
    if(changed)reset();
    else{
      if(!frame&&mode!=='path'&&zoom===1&&yaw===0&&pitch===0)focus=bounds(map);
      redraw();
    }
  },reset,zoom:scale,dispose(){
    disposed=true;resize.disconnect();cancelAnimationFrame(request);
    canvas.onpointerdown=canvas.onpointermove=canvas.onpointerup=canvas.onpointercancel=canvas.onlostpointercapture=canvas.onwheel=null;
    clearTimeout(idle);
    map=image=depth=weights=null;touch.clear();
  }};
}
