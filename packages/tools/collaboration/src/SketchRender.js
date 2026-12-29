import * as THREE from 'three';
import sketch from '../shared/sketch.cjs';

const {distance,mix}=sketch;

// Round freehand samples in board space. A short segment shares its midpoint
// with the next curve. Bound corner rounding on sparse mouse moves and never
// move an endpoint, a deliberate turn or a pressure-indexed sample.
function path(stroke,pen) {
  const {points,pressure,shape}=stroke;
  if(points.length<3 || shape!=='free' || pressure || stroke.widths)return points;
  const result=pen?null:[points[0]];
  if(pen)pen.start(points[0]);
  for(let i=1;i<points.length-1;i++) {
    const a=points[i-1],b=points[i],c=points[i+1],ab=distance(a,b),bc=distance(b,c);
    const sharp=distance(a,c)**2 <= ab*ab+bc*bc && Math.min(ab,bc)>.003;
    if(sharp || ab<.0003 || bc<.0003) {
      if(pen)pen.line(b);else result.push(b);
      continue;
    }
    const p=mix(b,a,Math.min(.5,.014/ab)),q=mix(b,c,Math.min(.5,.014/bc));
    if(pen) {
      pen.line(p);
      pen.curve(b,q);
    } else {
      result.push(p,mix(mix(p,b,.5),mix(b,q,.5),.5),q);
    }
  }
  if(pen)pen.line(points[points.length-1]);else result.push(points[points.length-1]);
  return result;
}
function weight(stroke,index) {
  if(stroke.brush==='spray')return sketch.widthAt(stroke,index)*(stroke.spread?.[index]??1);
  if(sketch.flexible(stroke.brush)&&stroke.pressure)return sketch.widthAt(stroke,index)*sketch.footprint(stroke.brush,stroke.pressure[index]);
  const force=stroke.pressure&&stroke.brush!=='spray' ? .35+.95*stroke.pressure[index] : 1;
  return sketch.widthAt(stroke,index)*force;
}
function opacity(s) {
  return (s.opacity??1)*(s.brush==='highlight' ? .4 :s.brush==='pencil' ? .84 :1);
}
function pattern(s) {
  const w=Math.max(.004,s.width);
  return ({dash:[5,2.5],dot:[.04,2.2],dashdot:[5,2,.04,2]}[s.line]||[]).map(n=>n*w);
}
function random() {
  let seed=36213;
  return ()=>((seed=Math.imul(1664525,seed)+1013904223>>>0)/4294967296);
}
function note(d,s,x,y,scale) {
  const w=scale*sketch.noteSize[0],h=scale*sketch.noteSize[1];
  d.save();
  d.translate(x-w/2,y-h/2);
  d.fillStyle='#14213236';d.fillRect(w*.014,h*.025,w,h);
  d.fillStyle=s.color;d.fillRect(0,0,w,h);
  d.fillStyle='#00000012';d.fillRect(0,0,w,h*.16);
  d.fillStyle='#ffffffaa';d.beginPath();d.moveTo(w*.88,h);d.lineTo(w*.88,h*.82);d.lineTo(w,h*.82);d.fill();
  const rgb=parseInt(s.color.slice(1),16);
  d.fillStyle=((rgb>>16)*.299+(rgb>>8&255)*.587+(rgb&255)*.114)>148?'#1b2935':'#ffffff';
  d.textAlign='left';d.textBaseline='middle';
  // Wrap long words and identifiers without rendering user text as markup.
  const text=s.label.trim().replace(/\s+/g,' ');
  const font=Math.min(w*.115,w*1.04/Math.sqrt(text.length+1));
  d.font='600 '+font+'px system-ui, sans-serif';
  const lines=[];let row='';
  for(const c of text) {
    if(d.measureText(row+c).width>w*.86){lines.push(row);row='';}
    row+=c;
  }
  if(row)lines.push(row);
  const step=Math.min(font*1.2,h*.72/lines.length);
  d.scale(1,Math.min(1,step/font));
  lines.forEach((line,i)=>d.fillText(line.trim(),w*.065,(h*.53+(i-(lines.length-1)/2)*step)/Math.min(1,step/font),w*.86));
  d.restore();
}

// Smooth the centre and the contact radius together. One filled silhouette
// avoids darker joints where individual mouse events would otherwise overlap.
function bristles(d,s,k,xy){
  const oil=s.brush==='oil',pencil=s.brush==='pencil',flat=s.brush==='highlight'||s.brush==='marker';
  const samples=s.points.map((p,i)=>[...xy(p),Math.max(.22,k*weight(s,i,s.points.length)*.5)]);
  const pts=[samples[0]];
  for(let i=1;i<samples.length-1;i++){
    const a=samples[i-1],b=samples[i],c=samples[i+1];
    const x=b[0]-a[0],y=b[1]-a[1],u=c[0]-b[0],v=c[1]-b[1];
    if(x*u+y*v<=0){pts.push(b);continue;}
    const q=mix(b,a,Math.min(.5,.012*k/Math.hypot(x,y)));
    const r=mix(b,c,Math.min(.5,.012*k/Math.hypot(u,v)));
    pts.push(q,mix(mix(q,b,.5),mix(b,r,.5),.5),r);
  }
  pts.push(samples.at(-1));
  const normals=pts.map(([x,y,r],i)=>{
    const a=pts[i-1]||pts[i],b=pts[i+1]||pts[i];
    const dx=b[0]-a[0],dy=b[1]-a[1],h=Math.hypot(dx,dy)||1;
    return [-dy*r/h,dx*r/h];
  });
  const edge=(i,t)=>[pts[i][0]+normals[i][0]*t,pts[i][1]+normals[i][1]*t];
  d.beginPath();
  for(let i=0;i<pts.length;i++){
    const [x,y,r]=pts[i];
    if(i&&i<pts.length-1&&normals[i-1][0]*normals[i+1][0]+normals[i-1][1]*normals[i+1][1]<0){
      d.moveTo(x+r,y);d.arc(x,y,r,0,Math.PI*2);
    }
    if(!i)continue;
    d.moveTo(...edge(i-1,1));d.lineTo(...edge(i-1,-1));
    d.lineTo(...edge(i,-1));d.lineTo(...edge(i,1));
  }
  d.globalAlpha=opacity(s)*(flat?1:oil ? .96:pencil ? .8:.86);
  d.fill();
  if(pencil||flat)return;
  d.lineCap='butt';
  const rng=random(),count=oil?20:12;
  for(let j=0;j<count;j++){
    const offset=(j/(count-1)-.5)*1.92;
    d.beginPath();
    for(let i=0;i<pts.length;i++){
      const p=edge(i,offset+.012*Math.sin(i*.32+j));
      d[i?'lineTo':'moveTo'](...p);
    }
    d.lineWidth=Math.max(.1,Math.min(k*s.width*.018,1.8)*(.5+rng()));
    d.strokeStyle=j%3?'#281605':'#fff3d9';
    d.globalAlpha=opacity(s)*(oil ? .07+.12*rng():.035+.058*rng());
    d.stroke();
  }
}

// Integrate soft atomised pigment over travelled distance, not event count.
// The gradient is evaluated at export resolution as well as during painting.
function mist(d,s,k,xy){
  const stamp=(x,y,r,dose)=>{
    r=Math.max(.5,r);
    const gradient=d.createRadialGradient(x,y,0,x,y,r);
    for(const t of [0,.12,.24,.36,.48,.6,.72,.84,1]){
      const a=t===1?0:1-Math.exp(-opacity(s)*dose*Math.exp(-4.4*t*t));
      gradient.addColorStop(t,s.color+Math.round(a*255).toString(16).padStart(2,'0'));
    }
    d.fillStyle=gradient;d.fillRect(x-r,y-r,r*2,r*2);
  };
  d.globalAlpha=1;
  const coords=s.points.map(xy),radius=i=>sketch.widthAt(s,i)*k*.5*(s.spread?.[i]??1);
  const start=s.pressure?.[0]||0;
  if(coords.length===1||start)stamp(...coords[0],radius(0),.38+5.2*start);
  let budget=4800;
  for(let i=1;i<coords.length;i++){
    const [x,y]=coords[i-1],dx=coords[i][0]-x,dy=coords[i][1]-y;
    const span=Math.hypot(dx,dy),r0=radius(i-1),r1=radius(i);
    const count=Math.min(Math.ceil(budget/(coords.length-i)),Math.max(1,Math.ceil(span/Math.max(.45,(r0+r1)*.105))));
    budget-=count;
    const p=s.pressure?.[i]??.18;
    for(let j=0;j<count;j++){
      const t=(j+.5)/count,r=r0+(r1-r0)*t;
      stamp(x+t*dx,y+t*dy,r,(.46+5*Math.min(.62,p))*span/(count*r*.845));
    }
    if(p>.62)stamp(...coords[i],r1,(p-.62)*11);
  }
}

// Rasterize the rubbed area in physical units. Deposit a fixed amount per
// distance travelled, so coalesced mouse events and XR frames agree.
export function rubMask(d,s,w,h,size=[2.4,1.4]) {
  if(s.mirror&&s.points.some(p=>p[0]!==0)){
    d.save();d.translate(w,0);d.scale(-1,1);
    rubMask(d,{...s,mirror:false},w,h,size);
    d.restore();
  }
  const k=w/size[0],ky=h/size[1],radius=i=>sketch.widthAt(s,i)*k*.5;
  const xy=([x,y])=>[w*.5+x*k,h*.5-y*ky];
  const dots=s.points.map(xy);
  const stamp=(x,y,r,dose)=>{
    r=Math.max(.36,r);
    const a=1-Math.pow(1-s.opacity,dose);
    d.globalAlpha=a;
    if(d.createRadialGradient&&s.hardness<1){
      const g=d.createRadialGradient(x,y,r*s.hardness,x,y,r);
      g.addColorStop(0,'#000');g.addColorStop(.5,'#0008');g.addColorStop(1,'#0000');
      d.fillStyle=g;d.fillRect(x-r,y-r,r*2,r*2);
    }else{
      d.fillStyle='#000';d.beginPath();d.arc(x,y,r,0,Math.PI*2);d.fill();
    }
  };
  d.save();
  if(dots.length===1)stamp(...dots[0],radius(0),1);
  let budget=12000;
  for(let i=1;i<dots.length;i++){
    const [x,y]=dots[i-1],dx=dots[i][0]-x,dy=dots[i][1]-y;
    const span=Math.hypot(dx,dy),a=radius(i-1),b=radius(i);
    const count=Math.min(Math.ceil(budget/(dots.length-i)),Math.max(1,Math.ceil(span/Math.max(.3,Math.min(a,b)*.2))));
    budget-=count;
    for(let j=0;j<count;j++){
      const t=(j+.5)/count,r=a+(b-a)*t;
      stamp(x+t*dx,y+t*dy,r,span/(count*r*(1+s.hardness)));
    }
  }
  d.restore();
}

export function paintStroke(d,s,w,h,size=[2.4,1.4]) {
  if(s.mirror&&s.points.some(p=>p[0]!==0)){
    d.save();d.translate(w,0);d.scale(-1,1);
    paintStroke(d,{...s,mirror:false},w,h,size);
    d.restore();
  }
  const k=w/size[0], ky=h/size[1];
  const xy=p=>[w/2+p[0]*k,h/2-p[1]*ky];
  if(s.shape==='note') {note(d,s,...xy(s.points[0]),k);return;}
  const {points}=s,n=points.length;
  d.save?.();
  if(s.blend)d.globalCompositeOperation=s.blend;
  d.strokeStyle=d.fillStyle=s.color;
  d.lineJoin='round'; d.lineCap=s.brush==='highlight'?'square':'round';
  d.globalAlpha=opacity(s);
  const dash=pattern(s);
  d.setLineDash?.(dash.map(x=>x*k));
  d.lineDashOffset=-(s.phase||0)*k;
  d.lineWidth=s.width*k;
  if(s.brush==='spray'&&!dash.length&&d.createRadialGradient){
    mist(d,s,k,xy);
  }else if(s.brush==='spray') {
    d.globalAlpha*=.65;
    aerosol(s,5500,(p,span,rng)=>{
      const [x,y]=xy(p),angle=rng()*Math.PI*2,r=rng()*span*k*.65;
      const size=Math.max(1,span*k*(.02+rng()*.05));
      d.fillRect(x+Math.cos(angle)*r-size/2,y+Math.sin(angle)*r-size/2,size,size);
    });
  } else if(n===1) {
    d.beginPath();d.arc(...xy(points[0]),weight(s,0,n)*k/2,0,Math.PI*2);d.fill();
  } else if(sketch.flexible(s.brush)&&!dash.length&&(s.pressure||s.widths||s.brush==='brush'||s.brush==='oil'||s.brush==='pencil')) {
    bristles(d,s,k,xy);
  } else if((s.widths||s.pressure)&&dash.length){
    // One fill keeps translucent dashes at the same opacity across samples.
    d.beginPath();
    segments(s,(a,b,width,prior)=>{
      const [x,y]=xy(a),[u,v]=xy(b),angle=Math.atan2(v-y,u-x);
      const start=prior*k*.5,end=width*k*.5;
      d.moveTo(x-Math.sin(angle)*start,y+Math.cos(angle)*start);
      d.arc(x,y,start,angle+Math.PI*.5,angle+Math.PI*1.5);
      d.arc(u,v,end,angle-Math.PI*.5,angle+Math.PI*.5);
    });
    d.fill();
  } else {
    d.beginPath();
    const samples=path(s,d.quadraticCurveTo && {
      start:p=>d.moveTo(...xy(p)),line:p=>d.lineTo(...xy(p)),
      curve:(control,end)=>d.quadraticCurveTo(...xy(control),...xy(end))
    });
    if(samples)for(let i=0;i<samples.length;i++) d[i?'lineTo':'moveTo'](...xy(samples[i]));
    d.stroke();
  }
  d.restore?.();
}

function segments(s,emit) {
  const points=path(s),dash=pattern(s);
  // Large outlines still reach their endpoint. Increase spacing when the
  // pattern would exceed the shared geometry budget for one packet.
  if(dash.length){
    let length=0;
    for(let i=1;i<points.length;i++)length+=distance(points[i-1],points[i]);
    const scale=Math.max(1,length*dash.length/(1600*dash.reduce((a,b)=>a+b,0)));
    for(let i=0;i<dash.length;i++)dash[i]*=scale;
  }
  let index=0,left=dash[0],count=0;
  if(dash.length){
    let phase=(s.phase||0)%dash.reduce((a,b)=>a+b,0);
    while(phase>=left){phase-=left;index=(index+1)%dash.length;left=dash[index];}
    left-=phase;
  }
  for(let i=1;i<points.length;i++){
    const a=points[i-1],b=points[i],length=distance(a,b);
    if(length<.00001)continue;
    const w=weight(s,i,points.length);
    if(!dash.length){emit(a,b,w,weight(s,i-1,points.length));continue;}
    let offset=0;
    while(offset<length && count++<2600) {
      const end=Math.min(length,offset+left);
      if(index%2===0){
        const prior=weight(s,i-1,points.length);
        emit(mix(a,b,offset/length),mix(a,b,end/length),prior+(w-prior)*end/length,prior+(w-prior)*offset/length);
      }
      left-=end-offset;offset=end;
      if(left<.000001){index=(index+1)%dash.length;left=dash[index];}
    }
    if(count>=2600)break;
  }
}

// Distribute the paint budget over all visible segments, including the last.
// A deterministic seed keeps the spray identical on replay and across clients.
function aerosol(s,budget,emit) {
  const rng=random(),parts=[];
  let total=0;
  segments(s,(a,b,w)=>{
    total+=Math.max(1,Math.min(budget,distance(a,b)*65/w));
    parts.push({a,b,w,total});
  });
  if(!parts.length){
    for(let i=0;i<54;i++)emit(s.points[0],s.width,rng);
    return;
  }
  const factor=Math.min(1,budget/total);
  let offset=0;
  for(const {a,b,w,total} of parts){
    const n=Math.round(total*factor)-offset;
    for(let i=0;i<n;i++)emit(mix(a,b,(i+rng())/n),w,rng);
    offset+=n;
  }
}

// A single bounded geometry per packet, even for dotted ink and aerosol.
export function spatialStroke(s) {
  const vertices=[],faces=[],spray=s.brush==='spray';
  const axis=new THREE.Vector3(),u=new THREE.Vector3(),v=new THREE.Vector3();
  const sides=s.brush==='highlight'?4:7;
  if(spray)aerosol(s,8000,(p,w,rng)=>{
    for(const value of p)vertices.push(value+(rng()+rng()-1)*w*.7);
  });
  else segments(s,(a,b,w,startWidth=w)=>{
    axis.set(b[0]-a[0],b[1]-a[1],b[2]-a[2]);
    const base=vertices.length/3;
    axis.normalize();
    u.set(0,0,1);
    if(Math.abs(axis.z)>.96)u.set(0,1,0);
    u.cross(axis).normalize();v.crossVectors(axis,u);
    const thick=s.brush==='highlight' ? .22 :1;
    for(const [point,sign,diameter] of [[a,-1,startWidth],[b,1,w]]){
      const end=diameter*.42;
      for(let i=0;i<sides;i++){
        const angle=i*2*Math.PI/sides,r=Math.cos(angle)*diameter*.5,t=Math.sin(angle)*diameter*.5*thick;
        vertices.push(point[0]+u.x*r+v.x*t,point[1]+u.y*r+v.y*t,point[2]+u.z*r+v.z*t);
      }
      vertices.push(point[0]+axis.x*sign*end,point[1]+axis.y*sign*end,point[2]+axis.z*sign*end);
    }
    for(let i=0;i<sides;i++){
      const p=base+i,q=base+(i+1)%sides,r=p+sides+1,t=q+sides+1;
      faces.push(p,q,r,q,t,r,base+sides,q,p,base+2*sides+1,r,t);
    }
  });
  const geo=new THREE.BufferGeometry();
  geo.setAttribute('position',new THREE.Float32BufferAttribute(vertices,3));
  const color=new THREE.Color(s.color).convertSRGBToLinear(),alpha=opacity(s);
  const material={color,toneMapped:false,transparent:alpha<1,opacity:alpha,depthWrite:alpha===1};
  if(spray)return new THREE.Points(geo,new THREE.PointsMaterial({...material,size:Math.max(.001,s.width*.073)}));
  geo.setIndex(faces);
  return new THREE.Mesh(geo,new THREE.MeshBasicMaterial(material));
}

// Local origin is the writing tip. Positive Z follows the shaft towards the
// hand, so changing the instrument cannot shift the contact point.
export function instrument(kind,ink) {
  const tool=new THREE.Group();
  tool.name=sketch.pigments.media[kind]?.name||sketch.brushes[kind]||'Borrador';
  const steel='#b4c0ce',rubber='#243745',ivory='#f0eee2';
  function part(id,geometry,z,color,metal=0) {
    const material=new THREE.MeshStandardMaterial({color:new THREE.Color(color).convertSRGBToLinear(),roughness:metal ? .3 :.56,metalness:metal});
    const p=new THREE.Mesh(geometry,material);
    p.name=id;p.userData.equipmentComponentId='sketch-'+kind+'-'+id;
    p.position.z=z;tool.add(p);return p;
  }
  function shaft(id,z,start,end,r0,r1,color,metal=0,n=12) {
    const g=new THREE.CylinderBufferGeometry(r1,r0,end-start,n);
    g.rotateX(Math.PI/2);
    return part(id,g,z+(start+end)/2,color,metal);
  }
  // Local origin is the working tip. Each handle has a physical grasp centre.
  tool.userData.sketchTool=kind;
  tool.userData.gripCenter=kind==='spray'?[0,-.082,.034]:kind==='erase'?[0,0,.022]:
    kind==='tape'?[0,-.013,.052]:[0,0,({pencil:.043,brush:.077,oil:.077,highlight:.052,marker:.047,
      knife:.087,charcoal:.042,pastel:.042,ink:.043,sponge:.021})[kind]];
  if(kind==='tape'){
    const shell=new THREE.Shape();
    shell.moveTo(-.03,-.0265);shell.lineTo(.03,-.0265);shell.lineTo(.03,.005);
    shell.quadraticCurveTo(.03,.0265,.009,.0265);shell.lineTo(-.009,.0265);
    shell.quadraticCurveTo(-.03,.0265,-.03,.005);shell.closePath();
    const casing=new THREE.ExtrudeBufferGeometry(shell,{depth:.054,bevelThickness:.002,bevelSize:.002,bevelSegments:2,curveSegments:5});
    casing.translate(0,0,-.027);casing.rotateY(-Math.PI/2);
    const body=part('carcasa',casing,.052,'#ffba21');
    body.position.y=-.013;
    const strip=part('cinta',new THREE.BoxBufferGeometry(.021,.002,.021),.0105,'#ffc241');
    const hook=part('gancho',new THREE.BoxBufferGeometry(.023,.011,.002),.001,steel,.75);
    hook.position.y=-.004;
    const brake=part('freno',new THREE.BoxBufferGeometry(.022,.007,.021),.049,rubber);
    brake.position.y=.018;
    const wheel=part('carrete',new THREE.CylinderBufferGeometry(.022,.022,.061,18),.052,'#153443');
    wheel.position.y=-.013;wheel.rotation.z=Math.PI/2;
    const hub=part('eje',new THREE.CylinderBufferGeometry(.013,.013,.062,16),.052,'#ffca44',.15);
    hub.position.y=-.013;hub.rotation.z=Math.PI/2;
  } else if(kind==='ink'){
    shaft('plumín',0,0,.016,.0005,.004,'#c69642',.64);
    shaft('sección',0,.016,.057,.0045,.0056,'#203841');
    shaft('anillo',0,.057,.060,.006,.006,'#c69642',.7);
    shaft('cuerpo',0,.060,.133,.006,.005,ink);
    shaft('remate',0,.133,.143,.005,.002,'#c69642',.7);
  } else if(kind==='sponge'){
    const foam=part('esponja',new THREE.SphereBufferGeometry(1,20,12),.022,'#e0af5c');
    foam.scale.set(.038,.026,.022);
    const stain=part('pigmento',new THREE.SphereBufferGeometry(1,20,10),.007,ink);
    stain.scale.set(.03,.021,.007);
  } else if(kind==='knife') {
    const blade=new THREE.Shape();
    blade.moveTo(-.016,0);blade.lineTo(.016,0);blade.lineTo(.014,.017);
    blade.lineTo(.003,.05);blade.lineTo(-.003,.05);blade.lineTo(-.014,.017);blade.closePath();
    const metal=new THREE.ExtrudeBufferGeometry(blade,{depth:.0012,bevelEnabled:false});
    metal.translate(0,0,-.0006);metal.rotateX(Math.PI/2);
    part('hoja',metal,0,steel,.68);
    part('filo',new THREE.BoxBufferGeometry(.032,.0021,.006),.003,ink);
    shaft('cuello',0,.047,.068,.002,.003,steel,.65);
    shaft('virola',0,.064,.076,.0055,.0065,'#cea260',.6);
    shaft('mango',0,.076,.142,.0065,.009,'#77422c');
    shaft('remate',0,.142,.164,.009,.004,'#67321c');
  } else if(kind==='pastel'||kind==='charcoal') {
    const chalk=kind==='pastel',radius=chalk ? .007 :.0055;
    shaft('punta',0,0,.01,radius*.74,radius,ink,0,8);
    shaft('barra',0,.01,.103,radius,radius,ink,0,8);
    shaft('papel',0,.024,.089,radius+.0003,radius+.0003,chalk?ivory:'#394250',0,8);
    for(const z of [.028,.08])shaft('banda',0,z,z+.004,radius+.0005,radius+.0005,ink,0,8);
  } else if(kind==='pencil') {
    shaft('grafito',0,0,.005,.00055,.0016,ink);
    shaft('cedro',0,.005,.019,.0016,.0047,'#eac294',0,6);
    shaft('cuerpo',0,.019,.156,.0047,.0047,'#f5b835',0,6);
    shaft('virola',0,.156,.169,.0048,.0048,steel,.8);
    shaft('goma',0,.169,.177,.0044,.0044,'#ed9782');
  } else if(kind==='brush'||kind==='oil') {
    if(kind==='oil')part('punta',new THREE.BoxBufferGeometry(.015,.007,.016),.008,ink);
    else shaft('punta',0,0,.016,.0007,.0059,ink);
    shaft('cerdas',0,.016,.029,.0059,.005,'#9c5732');
    shaft('virola',0,.029,.063,.0052,.0045,steel,.85);
    shaft('anillo',0,.054,.057,.0049,.0049,rubber);
    shaft('mango',0,.063,.109,.0044,.006,'#236761');
    shaft('cola',0,.109,.201,.006,.0025,'#236761');
  } else if(kind==='spray') {
    const body=shaft('bote',0,-.068,.068,.032,.032,ivory,0,20);
    const cap=shaft('hombro',0,.068,.083,.032,.012,steel,.7,20);
    const band=shaft('etiqueta',0,-.037,.038,.0323,.0323,ink,0,20);
    const base=shaft('base',0,-.071,-.067,.033,.033,steel,.75,20);
    const top=shaft('pulsador',0,.083,.097,.01,.01,rubber);
    for(const p of [body,cap,band,base,top]){p.position.y=p.position.z-.09;p.position.z=.034;p.rotation.x=-Math.PI/2;}
    shaft('boquilla',0,0,.025,.004,.004,ink);
  } else if(kind==='erase') {
    part('fieltro',new THREE.BoxBufferGeometry(.075,.034,.009),.0045,rubber);
    part('agarre',new THREE.BoxBufferGeometry(.076,.035,.021),.0195,'#37a79c');
  } else {
    const chisel=kind==='highlight';
    if(chisel)part('bisel',new THREE.BoxBufferGeometry(.012,.003,.009),.0045,ink).rotation.z=-.45;
    else shaft('punta',0,0,.009,.0018,.0039,ink);
    shaft('cuello',0,.009,.021,.0055,.009,rubber);
    shaft('agarre',0,.021,.054,.0091,.0091,ink);
    shaft('cuerpo',0,.054,.128,.009,.009,chisel?ink:ivory);
    shaft('tapa',0,.128,.153,.01,.01,ink);
    part('clip',new THREE.BoxBufferGeometry(.006,.002,.038),.132,rubber).position.y=.0105;
  }
  return tool;
}
