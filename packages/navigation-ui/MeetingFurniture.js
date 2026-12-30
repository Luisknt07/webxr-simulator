import * as THREE from 'three';
import {solid} from './LobbyBodies.js';
import {texture} from './LobbySigns.js';

// Procedural, tileable upholstery and book-matched oak. No image requests or
// real-time shadow maps. All the static pieces of each finish share one draw.
function finish(wood){
  return texture(wood?1024:256,wood?512:256,(g,w=wood?1024:256,h=wood?512:256)=>{
    let seed=3809;
    const noise=()=>((seed=seed*16807%2147483647)/2147483647);
    const img=g.createImageData(w,h),data=img.data;
    for(let y=0;y<h;y++)for(let x=0;x<w;x++){
      const p=(y*w+x)*4;
      let value;
      if(wood){
        const wave=Math.sin(6.2832*x/w),v=y+.9*wave*Math.sin(y*.216)+
          6*Math.cos(6.2832*x/w)*Math.sin(y*.036)+1.7*Math.sin(y*.14+2*wave);
        const fiber=Math.sin(v*.91+.47*Math.sin(v*3.8));
        value=221+7*Math.sin(v*.153)+5*fiber-29*Math.pow(Math.abs(fiber),12)+
          12*(noise()-.5)+((y>>6)%3)*4-(y%64===0?48:0);
      }else{
        value=215+18*Math.sin(x*Math.PI/2)*Math.cos(y*Math.PI/2)+40*(noise()-.5);
      }
      data[p]=value;data[p+1]=value;data[p+2]=value;data[p+3]=255;
    }
    g.putImageData(img,0,0);
  });
}

// Subdivide only the rounded bands. Keep flat faces flat, with continuous
// rounded normals and a slightly cupped back for each upholstered shell.
function rounded(w,h,d,r,bend=0){
  const geo=new THREE.BoxBufferGeometry(w,h,d,bend?12:6,6,6);
  const {position,normal}=geo.attributes,p=new THREE.Vector3(),n=p.clone();
  const limits=new THREE.Vector3(w/2,h/2,d/2),core=limits.clone().addScalar(-r),low=core.clone().negate();
  for(let i=0;i<position.count;i++){
    p.fromBufferAttribute(position,i);
    for(const a of ['x','y','z']){
      const u=p[a]/limits[a],t=Math.abs(u),flat=bend&&a==='x'?.66:.33334;
      p[a]=Math.sign(u)*(t<=flat?t/flat*(core[a]-.001):core[a]+(t-flat)/(1-flat)*r);
    }
    n.copy(p).clamp(low,core);
    p.sub(n).normalize();n.addScaledVector(p,r);
    if(bend){
      n.z-=bend*n.x*n.x;
      p.x+=2*bend*n.x*p.z;p.normalize();
    }
    normal.setXYZ(i,p.x,p.y,p.z);position.setXYZ(i,n.x,n.y,n.z);
  }
  return geo;
}

export function meetingFurniture(root,bind,accent,layout){
  const chairs=[];
  const {seats,tables,format}=layout,rows=format==='rows',simple=format==='table';
  const end=rows?seats[seats.length-1].x+.54:simple?tables[0].x+tables[0].w/2+.3:7;
  const left=rows?-3.05:-4.31,cz=rows?-.32:-.85,depth=rows?7.5:simple?3.15:5.12;
  const oak=finish(true),weave=finish(false);
  oak.wrapS=oak.wrapT=weave.wrapS=weave.wrapT=THREE.RepeatWrapping;
  const bins=new Map(),key=new THREE.Vector3(.3,.8,.49).normalize();
  const p=new THREE.Vector3(),n=p.clone(),c=new THREE.Color();
  function add(geo,x,y,z,tone,kind='frame',angle=null){
    if(!bins.has(kind))bins.set(kind,{points:[],colors:[],uv:[],index:[]});
    const bin=bins.get(kind),offset=bin.points.length/3,{position,normal}=geo.attributes;
    c.set(tone).convertSRGBToLinear();
    for(let i=0;i<position.count;i++){
      p.fromBufferAttribute(position,i);n.fromBufferAttribute(normal,i);
      if(kind==='wood')bin.uv.push((p.x+p.y*.18)/2.7+.5,(p.z+p.y*.31)/1.31+.5);
      else if(kind.startsWith('seat')||kind==='felt')bin.uv.push((p.x+p.z)*1.26,(p.y+p.z*.84)*1.26);
      if(angle){p.applyEuler(angle);n.applyEuler(angle);}
      const v=Math.max(0,n.dot(key)),k=kind==='light'?1:
        (.48+.55*v+Math.pow(v,9)*.22)*Math.min(1,(p.y+y)*1.56+.44);
      bin.points.push(p.x+x,p.y+y,p.z+z);
      bin.colors.push(c.r*k,c.g*k,c.b*k);
    }
    if(geo.index)for(const j of geo.index.array)bin.index.push(offset+j);
    else for(let i=0;i<position.count;i++)bin.index.push(offset+i);
    geo.dispose();
  }
  const cuboid=(x,y,z,w,h,d,tone,kind,angle)=>add(new THREE.BoxBufferGeometry(w,h,d),x,y,z,tone,kind,angle);
  const drum=(x,y,z,r1,r2,h,tone,kind)=>add(new THREE.CylinderBufferGeometry(r2,r1,h,24),x,y,z,tone,kind);
  const floor=texture(1024,768,g=>{
    g.fillStyle='#1c2833';g.fillRect(0,0,1024,768);
    g.fillStyle='#394c56';g.fillRect(5,5,1014,758);
    for(let x=0;x<1024;x+=4)for(let y=0;y<768;y+=8){
      g.fillStyle=(x/4+y/8)%2?'#ffffff16':'#00000019';g.fillRect(x,y,3,7);
    }
    g.strokeStyle='#d2bea0';g.lineWidth=2;g.strokeRect(15,15,994,738);
    function shadow(x,y,w,h){
      g.save();g.translate(x,y);g.scale(w,h);
      const fill=g.createRadialGradient(0,0,.1,0,0,1);
      fill.addColorStop(0,'#060d15e6');fill.addColorStop(1,'#060d1500');
      g.fillStyle=fill;g.fillRect(-1,-1,2,2);g.restore();
    }
    if(seats.length>4){
      const u=x=>1024*(x-left)/(end-left),v=z=>384+768*(z-cz)/depth;
      for(const t of tables)shadow(u(t.x),v(t.z),700*t.w/(end-left),580*t.d/depth);
      for(const seat of seats)shadow(u(seat.x),v(seat.z),530/(end-left),390/depth);
      return;
    }
    shadow(596,384,436,265);
    for(const x of [415,798]){
      shadow(x,384,178,190);
      for(const y of [128,640])shadow(x,y,137,120);
    }
  });
  const rug=new THREE.Mesh(new THREE.PlaneBufferGeometry(end-left,depth),new THREE.MeshBasicMaterial({map:floor}));
  rug.name='Alfombra · mesa de trabajo';rug.rotation.x=-Math.PI/2;rug.position.set((end+left)/2,.013,cz);root.add(rug);
  const shell='#2d485b',alloy='#b6c1ca',dark='#172532',brass='#d6ae77';
  // Chamfered tabletop, recessed cable spine and two ribbed pedestal bases.
  for(const {x,z,w,d} of tables){
    solid(root,'Mesa de trabajo',x,z,w,.78,d);
    const radius=simple?.47:rows?.055:.12;
    for(const [rim,y,h,tone,kind] of [[0,.747,.053,'#ffc685','wood'],[.045,.704,.046,'#b68251','wood'],[.08,.67,.035,dark,'frame']]){
      add(rounded(w-rim,.97,d-rim,radius-rim*.35).scale(1,h/.97,1),x,y,z,tone,kind);
    }
    const long=w>d,length=long?w:d,legs=Math.max(2,Math.ceil(length/2.2));
    for(let j=0;j<legs;j++){
      const offset=(length-1.32)*(j/(legs-1)-.5);
      const px=x+(long?offset:0),pz=z+(long?0:offset),r=rows?.155:.265;
      drum(px,.054,pz,r,r*.95,.072,dark);
      drum(px,.093,pz,r*.86,r*.82,.016,brass);
      drum(px,.37,pz,r*.75,r*.65,.56,shell);
      if(!rows)for(let k=0;k<32;k++){
        const a=k*Math.PI/16;
        cuboid(px+.183*Math.sin(a),.373,pz+.183*Math.cos(a),.014,.55,.013,dark,'frame',new THREE.Euler(-.054,a,0,'YXZ'));
      }
    }
  }
  if(simple){
    add(rounded(1.52,.12,.183,.05).scale(1,.18,1),-2.42,.776,-.85,dark);
    for(const x of [-2.94,-1.90]){
      drum(x,.79,-.85,.066,.064,.018,'#080f16');
      drum(x,.801,-.85,.045,.045,.007,alloy);
      for(let j=-3;j<=3;j++)cuboid(x+.01*j,.805,-.85,.005,.003,.055,dark);
    }
  }
  for(const [i,seat] of seats.entries()){
    const {x,z,yaw}=seat;
    chairs.push(solid(root,'Silla '+(i+1),x,z,.64,1.04,.60,yaw));
    function local(geo,dx,y,dz,tone,kind,lean=0){
      add(geo,x+dx*Math.cos(yaw)+dz*Math.sin(yaw),y,z-dx*Math.sin(yaw)+dz*Math.cos(yaw),tone,kind,
        new THREE.Euler(lean,yaw,0,'YXZ'));
    }
    drum(x,.21,z,.043,.047,.32,alloy);
    drum(x,.14,z,.06,.055,.14,dark);
    drum(x,.36,z,.06,.153,.072,shell);
    for(let j=0;j<5;j++){
      const a=j*2*Math.PI/5,dx=Math.sin(a),dz=Math.cos(a);
      cuboid(x+.147*dx,.092,z+.147*dz,.038,.032,.266,alloy,'frame',new THREE.Euler(.14,a,0,'YXZ'));
      add(new THREE.CylinderBufferGeometry(.038,.038,.046,12),x+.278*dx,.055,z+.278*dz,dark,'frame',new THREE.Euler(0,a,Math.PI/2,'YXZ'));
    }
    const fabric='seat'+i;
    local(rounded(.60,.112,.548,.055),0,.419,0,shell,fabric);
    local(rounded(.56,.132,.51,.065),0,.469,-.022,'#8dc8ca',fabric);
    local(rounded(.606,.588,.108,.053,1.35),0,.738,.252,shell,fabric,-.16);
    local(rounded(.579,.55,.112,.055,1.35),0,.74,.224,'#74b1be',fabric,-.16);
    local(rounded(.527,.194,.14,.066,1.05),0,.626,.186,'#86bcc0',fabric,-.14);
    local(rounded(.15,.027,.012,.005),0,.803,.312,accent,'light',-.16);
    for(const sign of [-1,1]){
      local(rounded(.033,.234,.044,.015),.29*sign,.548,.055,alloy);
      local(rounded(.065,.044,.266,.021),.29*sign,.668,.006,shell,fabric);
    }
    if(!simple){
      const angle=yaw===Math.PI/2?yaw:z<-.85?Math.PI:0;
      const reach=rows?.59:.66;
      add(rounded(.63,.014,.30,.006),x-reach*Math.sin(angle),.776,z-reach*Math.cos(angle),'#29404b','frame',new THREE.Euler(0,angle,0));
      continue;
    }
    const dz=z<-.85?-.321:.321;
    add(rounded(.695,.014,.349,.006),x,.776,-.85+dz,'#29404b');
    // A notebook, an elastic band, and a pen on each writing pad.
    const rz=z<-.85?-1:1;
    const tilt=new THREE.Euler(0,-.106*rz,0);
    for(const [y,h,color] of [[.788,.008,dark],[.804,.025,'#fff3d8'],[.819,.007,i%2?'#be7241':'#477879']]){
      cuboid(x-.09*rz,y,-.85+dz,.181,h,.239,color,'frame',tilt);
    }
    cuboid(x-.023*rz,.824,-.85+dz,.009,.003,.238,brass,'frame',tilt);
    for(const [j,h,r,color] of [[0,.139,.006,dark],[.054,.023,.0064,brass],[-.076,.013,.003,alloy]])
      add(new THREE.CylinderBufferGeometry(r,r,h,10),x+.055*rz,.792,-.85+dz+j,color,'frame',new THREE.Euler(Math.PI/2,0,0));
  }
  // Inset acoustic backing, edge lights and a suspended task light.
  cuboid(-5.002,1.924,-.85,.061,2.97,3.19,'#222f3a','felt');
  for(const side of [-1,1]){
    cuboid(-4.962,1.925,-.85+1.59*side,.045,2.965,.024,'#ffdfad','light');
    cuboid(-2.42+.83*side,3.97,-.85,.014,2.9,.009,dark);
  }
  cuboid(-2.42,5.397,-.85,2.14,.086,.123,'#94613a','wood');
  add(rounded(2.25,.058,.084,.018),-2.42,2.521,-.85,dark);
  cuboid(-2.42,2.49,-.85,2.208,.009,.055,'#fff1d2','light');
  for(const [kind,bin] of bins){
    const geo=new THREE.BufferGeometry();
    geo.setAttribute('position',new THREE.Float32BufferAttribute(bin.points,3));
    geo.setAttribute('color',new THREE.Float32BufferAttribute(bin.colors,3));
    if(bin.uv.length)geo.setAttribute('uv',new THREE.Float32BufferAttribute(bin.uv,2));
    geo.setIndex(bin.index);
    const seat=kind.startsWith('seat');
    const map=kind==='wood'?oak:seat||kind==='felt'?weave:null;
    const mesh=new THREE.Mesh(geo,new THREE.MeshBasicMaterial({map,vertexColors:THREE.VertexColors}));
    if(seat){
      const index=Number(kind.slice(4));
      mesh.name='Asiento '+(index+1);mesh.userData.meetingSeat=index;
      bind(mesh,'seat-'+index);
    }else mesh.name='Mesa de trabajo · '+kind;
    root.add(mesh);
  }
  return chairs;
}
