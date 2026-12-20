'use strict';
function download(data,name,type='application/json'){
  const a=document.createElement('a');
  a.href=URL.createObjectURL(new Blob([data],{type}));a.download=name;a.click();
  setTimeout(()=>URL.revokeObjectURL(a.href),30000);
}

function viewport(canvas,paint,pick,enabled=()=>true){
  const surface=canvas.parentElement,ctx=canvas.getContext('2d');
  let image,offsetX=0,offsetY=0,scale=1,base=1,press;
  const observer=new ResizeObserver(()=>zoom(0));observer.observe(surface);
  function zoom(factor,x=surface.clientWidth/2,y=surface.clientHeight/2){
    if(!image||!surface.clientHeight||!surface.clientWidth)return;
    base=Math.min(surface.clientWidth/image.width,surface.clientHeight/image.height);
    const next=factor?Math.max(base,Math.min(16,scale*factor)):base;
    offsetX=factor?x-(x-offsetX)*next/scale:(surface.clientWidth-image.width*base)/2;
    offsetY=factor?y-(y-offsetY)*next/scale:(surface.clientHeight-image.height*base)/2;
    scale=next;draw();
  }
  function draw(){
    const w=surface.clientWidth,h=surface.clientHeight,dpr=Math.min(2,window.devicePixelRatio||1);
    const width=Math.round(w*dpr),height=Math.round(h*dpr);
    if(canvas.width!==width||canvas.height!==height){canvas.width=width;canvas.height=height;}
    ctx.setTransform(dpr,0,0,dpr,0,0);ctx.clearRect(0,0,w,h);
    if(!image)return;
    const clip=(v,s)=>s>=0?s/2:Math.min(0,Math.max(s,v));
    offsetX=clip(offsetX,w-image.width*scale);offsetY=clip(offsetY,h-image.height*scale);
    paint(ctx,image,offsetX,offsetY,scale);
  }
  canvas.onwheel=e=>{e.preventDefault();zoom(e.deltaY>0?.8:1.25,e.offsetX,e.offsetY);};
  const touches=new Map();
  const local=e=>{const b=canvas.getBoundingClientRect();return {x:e.clientX-b.left,y:e.clientY-b.top};};
  const pinch=()=>{const [a,b]=touches.values();return {x:(a.x+b.x)/2,y:(a.y+b.y)/2,d:Math.hypot(a.x-b.x,a.y-b.y)};};
  canvas.onpointerdown=e=>{
    if(!image||e.button!==0||!enabled())return;
    canvas.setPointerCapture(e.pointerId);
    const p=local(e);touches.set(e.pointerId,p);
    press=touches.size===1?{...p,left:offsetX,top:offsetY,id:e.pointerId}:null;
  };
  canvas.onpointermove=e=>{
    if(!touches.has(e.pointerId))return;
    const before=touches.size===2&&pinch(),p=local(e);
    touches.set(e.pointerId,p);
    if(before){
      const after=pinch();
      if(before.d>4&&after.d>4)zoom(after.d/before.d,before.x,before.y);
      return;
    }
    if(press?.id!==e.pointerId)return;
    const dx=p.x-press.x,dy=p.y-press.y;
    if(!press.moved&&Math.hypot(dx,dy)<5)return;
    press.moved=true;offsetX=press.left+dx;offsetY=press.top+dy;draw();
  };
  canvas.onpointercancel=canvas.onlostpointercapture=e=>{
    touches.delete(e.pointerId);
    if(press?.id===e.pointerId)press=null;
  };
  canvas.onpointerup=e=>{
    touches.delete(e.pointerId);
    const p=press;press=null;
    const pos=local(e);
    if(!image||!p||p.id!==e.pointerId||p.moved||Math.hypot(pos.x-p.x,pos.y-p.y)>=5||!enabled())return;
    const x=(pos.x-offsetX)/scale,y=(pos.y-offsetY)/scale;
    if(x>=0&&x<image.width&&y>=0&&y<image.height)pick(x,y,scale);
  };
  function reset(next){
    image=next;press=null;touches.clear();
    if(image)zoom(0);else draw();
  }
  return {draw,zoom,reset,disconnect(){observer.disconnect();image=null;touches.clear();}};
}
module.exports={viewport,download};
