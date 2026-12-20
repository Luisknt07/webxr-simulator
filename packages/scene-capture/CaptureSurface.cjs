'use strict';
// Shared by the public preview and private capture tools.
function download(data,name,type='application/json'){
  const a=document.createElement('a');
  a.href=URL.createObjectURL(new Blob([data],{type}));a.download=name;a.click();
  setTimeout(()=>URL.revokeObjectURL(a.href),30000);
}

function viewport(canvas,paint,pick,enabled=()=>true,gesture){
  const surface=canvas.parentElement,ctx=canvas.getContext('2d');
  let image,offsetX=0,offsetY=0,scale=1,base=1,press;
  function cancel(){press?.drag?.cancel?.();press=null;}
  const observer=new ResizeObserver(()=>{cancel();zoom(0);});observer.observe(surface);
  function zoom(factor,x=surface.clientWidth/2,y=surface.clientHeight/2){
    if(!image||!surface.clientHeight||!surface.clientWidth)return;
    base=Math.min(surface.clientWidth/image.width,surface.clientHeight/image.height);
    const next=factor?Math.max(base,Math.min(16,scale*factor)):base;
    offsetX=factor?x-(x-offsetX)*next/scale:(surface.clientWidth-image.width*base)/2;
    offsetY=factor?y-(y-offsetY)*next/scale:(surface.clientHeight-image.height*base)/2;
    scale=next;draw();
  }
  function focus(x,y,width,height){
    if(!image)return;
    const w=surface.clientWidth,h=surface.clientHeight;
    scale=Math.max(base,Math.min(16,w/Math.max(1,width),h/Math.max(1,height)));
    offsetX=w/2-x*scale;offsetY=h/2-y*scale;draw();
  }
  function draw(){
    const w=surface.clientWidth,h=surface.clientHeight;
    const dpr=Math.min(2,window.devicePixelRatio||1,gesture?Math.sqrt(4000000/(w*h)):Infinity);
    const width=Math.round(w*dpr),height=Math.round(h*dpr);
    if(canvas.width!==width||canvas.height!==height){canvas.width=width;canvas.height=height;}
    ctx.setTransform(dpr,0,0,dpr,0,0);ctx.clearRect(0,0,w,h);
    if(!image)return;
    const clip=(v,s)=>s>=0?s/2:Math.min(0,Math.max(s,v));
    offsetX=clip(offsetX,w-image.width*scale);offsetY=clip(offsetY,h-image.height*scale);
    paint(ctx,image,offsetX,offsetY,scale);
  }
  canvas.onwheel=e=>{e.preventDefault();if(press||!enabled())return;zoom(e.deltaY>0?.8:1.25,e.offsetX,e.offsetY);};
  const touches=new Map();
  const local=e=>{const b=canvas.getBoundingClientRect();return {x:e.clientX-b.left,y:e.clientY-b.top};};
  const pinch=()=>{const [a,b]=touches.values();return {x:(a.x+b.x)/2,y:(a.y+b.y)/2,d:Math.hypot(a.x-b.x,a.y-b.y)};};
  canvas.onpointerdown=e=>{
    if(!image||e.button!==0||!enabled())return;
    canvas.setPointerCapture(e.pointerId);
    const p=local(e);touches.set(e.pointerId,p);
    cancel();
    if(touches.size===1){
      const drag=gesture?.((p.x-offsetX)/scale,(p.y-offsetY)/scale,scale);
      press={...p,left:offsetX,top:offsetY,id:e.pointerId,drag};
    }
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
    press.moved=true;
    if(press.drag)press.drag.move((p.x-offsetX)/scale,(p.y-offsetY)/scale);
    else{offsetX=press.left+dx;offsetY=press.top+dy;draw();}
  };
  canvas.onpointercancel=canvas.onlostpointercapture=e=>{
    touches.delete(e.pointerId);
    if(press?.id===e.pointerId)cancel();
  };
  canvas.onpointerup=e=>{
    touches.delete(e.pointerId);
    const p=press;press=null;
    const pos=local(e);
    if(!image||!p||p.id!==e.pointerId||!enabled())return;
    if(p.drag&&p.moved){p.drag.move((pos.x-offsetX)/scale,(pos.y-offsetY)/scale);return;}
    if(p.moved||Math.hypot(pos.x-p.x,pos.y-p.y)>=5)return;
    const x=(pos.x-offsetX)/scale,y=(pos.y-offsetY)/scale;
    if(x>=0&&x<image.width&&y>=0&&y<image.height)pick(x,y,scale);
  };
  function reset(next){
    cancel();image=next;touches.clear();
    if(image)zoom(0);else draw();
  }
  return {draw,zoom,focus,reset,disconnect(){observer.disconnect();image=null;touches.clear();}};
}
module.exports={viewport,download};
