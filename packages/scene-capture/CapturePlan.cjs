'use strict';

// Planning estimates use the horizontal field of view of the active crop.
// No EXIF altitude or image similarity is treated as a physical scale.
const rad=Math.PI/180;
function optics({distance,fov,px,py}){
  if(![distance,fov,px,py].every(Number.isFinite)||distance<.05||distance>5000||
    fov<10||fov>150||![px,py].every(v=>Number.isInteger(v)&&v>=240&&v<=16384))
    throw Error('Comprueba la distancia, el ángulo horizontal y la resolución.');
  const width=2*distance*Math.tan(fov*rad/2),pixel=width/px;
  return {width,height:pixel*py,pixel};
}

function plan(o){
  const lens=optics(o);
  const {mode,width,length,front,side,speed,shutter}=o;
  if(!['aerial','wall','object'].includes(mode)||![width,length,front,side,speed,shutter].every(Number.isFinite)||
    Math.min(width,length)<.05||Math.max(width,length)>50000||front<60||front>95||side<50||side>95||
    speed<0||speed>100||shutter<1||shutter>64000)throw Error('Revisa las dimensiones, los solapes, la velocidad y la exposición.');
  const across=mode==='aerial'?lens.width:lens.height;
  const along=mode==='aerial'?lens.height:lens.width;
  function grid(span,run,turned){
    const rows=1+Math.ceil(span/(across*(1-side/100)));
    const per=1+Math.max(2,Math.ceil(run/(along*(1-front/100))));
    const step=run/(per-1),gap=span/(rows-1);
    return {turned,rows,per,total:rows*per,step,gap,path:rows*run+span};
  }
  let lattice=mode==='aerial'?grid(width,length,false):grid(length,width,true);
  if(mode==='aerial'){
    // Prefer the layout with fewer pictures. Break ties by travel distance.
    const alt=grid(length,width,true);
    if(alt.total<lattice.total||alt.total===lattice.total&&alt.path<lattice.path)lattice=alt;
  }
  if(mode==='object'){
    // Use distance to the nearest surface, and a centre-facing circular pass.
    const radius=o.distance+width/2;
    const per=Math.max(36,Math.ceil(2*Math.PI*radius/(lens.width*(1-front/100))));
    const rows=Math.max(2,Math.ceil(Math.max(0,length-lens.height*.8)/(lens.height*(1-side/100)))+1);
    const gap=Math.min(length/(rows+1),lens.height*(1-side/100)),step=2*Math.PI*radius/per;
    lattice={rows,per,total:rows*per,step,gap,path:step*per*rows+gap*(rows-1),radius,turn:360/per,tooWide:width>lens.width*.85};
  }
  const {step,per,rows,total,gap,radius,turn,turned}=lattice;
  const points=[];
  // The UI never allocates a potentially enormous waypoint list.
  if(total<=160)for(let i=0;i<rows;i++)for(let k=0;k<per;k++){
    const j=i%2?per-k-1:k;
    if(mode==='object')points.push({row:i+1,x:radius*Math.cos(k*turn*rad),y:radius*Math.sin(k*turn*rad),z:(length-gap*(rows-1))/2+i*gap});
    else points.push({row:i+1,x:turned?step*j:gap*i,y:turned?gap*i:step*j});
  }
  return {...lattice,lens,points,interval:speed>0?step/speed:null,blur:speed/shutter/lens.pixel};
}

// A GPS track describes positions, not a camera yaw or a surface. Under a
// constant-height nadir assumption inscribed circles give a conservative
// footprint and circumscribed circles an upper bound independent of yaw.
function reviewTrack(records,lens){
  const valid=records.filter(p=>Number.isFinite(p.latitude)&&Number.isFinite(p.longitude)&&
    Math.abs(p.latitude)<89.99&&Math.abs(p.longitude)<=180&&(p.latitude||p.longitude));
  if(valid.length<3)throw Error('Faltan posiciones GPS. Usa los JPG originales del vuelo. El vídeo puede carecer de estas etiquetas.');
  if(records.length>160)throw Error('Revisa como máximo 160 fotos por lote.');
  const origin=valid[0],m=6371000*rad;
  const path=valid.map(p=>({id:p.id,x:m*Math.cos(origin.latitude*rad)*(((p.longitude-origin.longitude+540)%360)-180),
    y:m*(p.latitude-origin.latitude)}));
  const sites=[];
  for(const p of path)if(!sites.some(q=>Math.hypot(p.x-q.x,p.y-q.y)<.1))sites.push(p);
  if(sites.length<3)throw Error('Menos de tres posiciones GPS distintas. Comprueba la señal o cambia de punto de vista.');
  const xs=sites.map(p=>p.x),ys=sites.map(p=>p.y);
  const left=Math.min(...xs),bottom=Math.min(...ys),width=Math.max(...xs)-left,height=Math.max(...ys)-bottom;
  const size=Math.max(width,height),inner=Math.min(lens.width,lens.height)/2,outer=Math.hypot(lens.width,lens.height)/2;
  if(size>50000||!(inner>0&&Number.isFinite(outer)))throw Error('Revisa el lote y la altura sobre el terreno.');
  const jumps=[];
  for(let i=1;i<path.length;i++){
    const a=path[i-1],b=path[i],d=Math.hypot(a.x-b.x,a.y-b.y);
    if(d>2*outer)jumps.push([a.id,b.id]);
  }
  const rows=Math.max(1,Math.round(height/size*40)),cols=Math.max(1,Math.round(width/size*40));
  const cells=[];
  for(let j=0;j<rows;j++)for(let i=0;i<cols;i++){
    const x=left+(i+.5)*width/cols,y=bottom+(j+.5)*height/rows;
    let sure=0,possible=0,closest=Infinity,id;
    for(const p of sites){
      const d=Math.hypot(p.x-x,p.y-y);
      if(d<=inner)sure++;
      if(d<=outer)possible++;
      if(d<closest){closest=d;id=p.id;}
    }
    cells.push({i,j,x,y,id,sure,possible,closest});
  }
  // Group nearby advice. Never equate the bounding rectangle with the
  // operator's target or a pair of nearby readings with image matches.
  const priority=[];
  for(const c of cells.filter(c=>c.sure<3).sort((a,b)=>a.possible-b.possible||a.sure-b.sure||b.closest-a.closest)){
    if(priority.every(p=>Math.hypot(c.x-p.x,c.y-p.y)>Math.max(size/5,inner)))priority.push(c);
    if(priority.length===3)break;
  }
  return {cells,path,sites:sites.length,jumps,priority,missing:records.length-valid.length,rows,cols,
    left,bottom,width,height,insufficient:cells.filter(c=>c.possible<3).length,strong:cells.filter(c=>c.sure>=3).length};
}

function weakViews(stations){
  return stations.filter(c=>c.evidence?.length===24).map(c=>{
    const covered=c.evidence.filter(n=>n>=3).length;
    return {index:c.index,covered,features:c.features};
  }).sort((a,b)=>a.covered-b.covered||a.features-b.features||a.index-b.index);
}

module.exports={optics,plan,reviewTrack,weakViews};
