import * as THREE from 'three';
import spatial from '../render-three/src/SpatialPanel.cjs';
import {eastExtension} from './LobbyLayout.js';
import {texture,timber,type} from './LobbySigns.js';

// The native blue doors remain unobstructed. These points sit on the
// adjacent wall, to the left when looking at each doorway from the hall.
const beside=[[-3.4,1.54,-7.18,0],[-5.63,1.49,4.46,Math.PI/2],[6.08,1.54,6.62,Math.PI]];
const rear=[-1.207,1.595,6.65,Math.PI];

function mount(root,name,map,w,h,[x,y,z,yaw],radius=0,depth=0){
  const shape=depth?new THREE.BoxBufferGeometry(w,h,depth):
    radius?spatial.geometry(w,h,radius):new THREE.PlaneBufferGeometry(w,h);
  const mesh=new THREE.Mesh(shape,spatial.material(map,{transparent:false,depthWrite:true}));
  mesh.name=name;mesh.rotation.y=yaw;mesh.position.set(x,y,z);
  if(depth)mesh.translateZ(-depth/2);
  root.add(mesh);
  return mesh;
}

function heading(g,text,w,y,size){
  if(!text)return;
  g.save();g.shadowColor='#160d08';g.shadowOffsetY=4;g.shadowBlur=9;g.textAlign='center';
  type(g,text,w/2,y,size,w*.9,'#fff7e6',650);
  g.restore();
}

// The rear mat spans the old mural boundary including its baked shadow.
const rearBay={x:.52,width:12.1,face:6.56};
function galleryFloor(root,name,accent,width,depth,x,z,yaw){
  // Horizontal inlay between the visitor and the wall. The gilded line
  // returns at both ends, aligned with the slats and centred on the title.
  const w=1536,h=Math.round(w*depth/width);
  const map=texture(w,h,g=>{
    const gradient=g.createLinearGradient(0,0,0,h);
    gradient.addColorStop(0,'#1e2733');gradient.addColorStop(.4,'#465361');gradient.addColorStop(1,'#53606d');
    g.fillStyle=gradient;g.fillRect(0,0,w,h);
    let seed=182;
    const noise=()=>((seed=seed*16807%2147483647)/2147483647);
    for(let i=0;i<22000;i++){
      g.fillStyle=i%2?'#ffffff0b':'#0b1d3126';
      g.fillRect(noise()*w,noise()*h,2,1);
    }
    g.lineWidth=3;g.strokeStyle=accent;g.lineJoin='round';
    g.beginPath();g.moveTo(18,0);g.lineTo(18,h-42);g.lineTo(42,h-18);g.lineTo(w-42,h-18);
    g.lineTo(w-18,h-42);g.lineTo(w-18,0);g.stroke();
    g.fillStyle='#53606d';g.fillRect(w/2-30,h-27,60,20);
    g.fillStyle=accent;g.translate(w/2,h-18);
    g.fill(new Path2D('M-20 0L0 -10L20 0L0 10Z'));
  });
  // The original stripe is raised 18.3 mm. Use a solid 24 mm edge, so it
  // stays covered at grazing angles without modifying the native hall mesh.
  const mat=mount(root,name,map,width,depth,[x,0,z,yaw],0,.024);
  mat.rotation.set(-Math.PI/2,yaw,0,'YXZ');
  mat.position.set(x,.012,z);
  const {uv,normal}=mat.geometry.attributes;
  for(let i=0;i<uv.count;i++)if(normal.getZ(i)<.99)uv.setXY(i,.5,.995);
}
export function rearWall(root,title){
  // Cover the full aperture and its baked trim only while the mural is inactive.
  mount(root,'Revestimiento posterior',texture(1024,512,g=>{
    timber(g,1024,512,16);heading(g,title,1024,50,39);
  }),6.18,3.15,rear);
}

// Use the full height of the rear wall for a second run of exhibits.
function monumentWall(root,title){
  mount(root,'Galería posterior',texture(1664,640,g=>{
    timber(g,1664,640,16);
    heading(g,title,1664,71,51);
  }),rearBay.width,4.12,[rearBay.x,2.06,rearBay.face,Math.PI],0,.17);
}

function lines(g,text,width,start,maxRows,weight=700){
  let size=start,rows;
  do{
    g.font=weight+' '+size+'px "Segoe UI",Arial,sans-serif';
    rows=[''];
    for(const word of text.split(' ')){
      const row=rows.length-1,line=(rows[row]+' '+word).trim();
      if(rows[row] && g.measureText(line).width>width)rows.push(word);
      else rows[row]=line;
    }
    if(rows.length<=maxRows || size<=22)break;
    size-=2;
  }while(true);
  return {size,rows};
}

function cover(g,image,w,h){
  if(!image)return;
  const scale=Math.max(w/image.width,h/image.height);
  const dw=image.width*scale,dh=image.height*scale;
  g.save();g.beginPath();g.rect(0,0,w,h);g.clip();
  g.drawImage(image,(w-dw)/2,(h-dh)/2,dw,dh);g.restore();
}

function galleryFace(g,item,image,w,h){
  cover(g,image,w,h-108);
  const fade=g.createLinearGradient(0,h-415,0,h-105);
  fade.addColorStop(0,'#06142100');fade.addColorStop(.62,'#071825d9');fade.addColorStop(1,'#071825');
  g.fillStyle=fade;g.fillRect(0,h-415,w,415);
  const {size,rows}=lines(g,item.title,w-76,55,3);
  rows.forEach((line,i)=>type(g,line,38,h-169-(rows.length-1-i)*size*1.1,size,w-76,'#fff',700));
}

// Landscape labels keep the photograph readable from the other side of the room.
// Reserve the lower right corner for the action, even with a two-line title.
function landscape(g,item,image,number,accent,w,h){
  cover(g,image,w,h);
  const fade=g.createLinearGradient(0,h*.44,0,h);
  fade.addColorStop(0,'#05142000');fade.addColorStop(.7,'#071725e8');fade.addColorStop(1,'#061625');
  g.fillStyle=fade;g.fillRect(0,h*.44,w,h*.56);
  spatial.round(g,23,21,94,62,18,'#071825ec');
  type(g,number,44,51,42,54,accent,700);
  const {size,rows}=lines(g,item.title,w-265,44,2);
  rows.forEach((line,i)=>type(g,line,31,h-68+(i-(rows.length-1)/2)*size*1.06,size,w-265,'#fff',700));
  spatial.round(g,w-224,h-105,198,74,37,accent);
  type(g,'Entrar',w-197,h-70,36,103,'#102532',700);
  g.save();g.translate(w-62,h-68);
  g.strokeStyle='#102532';g.lineWidth=5;g.lineCap='round';g.lineJoin='round';
  g.stroke(new Path2D('M-16 0H16M3 -13L16 0 3 13'));g.restore();
  g.lineWidth=5;g.strokeStyle=accent;g.strokeRect(0,0,w,h);
}

function sideGuide(g,item,image,w,h,text){
  cover(g,image,w,285);
  const title=lines(g,item.title,w-72,44,2);
  title.rows.forEach((line,i)=>type(g,line,36,335+i*title.size*1.1,title.size,w-72,'#fff',700));
  const top=title.rows.length===1?400:442;
  const body=lines(g,text,w-72,29,title.rows.length===1?6:5,500);
  body.rows.forEach((line,i)=>type(g,line,36,top+i*body.size*1.23,body.size,w-72,'#dcedf3',500));
}

// Use catalogue previews only. Text and the hit area are ready even if an
// image fails to decode. Never repaint a texture after a room switch.
function photograph(root,item,src,number,accent,w,h,pose,description){
  const width=w>h?832:512,height=Math.round(width*h/w);
  function paint(g,image){
    g.fillStyle='#071825';g.fillRect(0,0,width,height);
    if(w>h)return landscape(g,item,image,number,accent,width,height);
    if(description)sideGuide(g,item,image,width,height,description);
    else galleryFace(g,item,image,width,height);
    spatial.round(g,27,28,108,76,22,'#071825ec');
    type(g,number,51,65,49,63,accent,700);
    spatial.round(g,36,height-112,width-72,78,39,accent);
    type(g,'Entrar',73,height-76,42,253,'#102532',700);
    g.strokeStyle='#102532';g.lineWidth=6;g.lineCap='round';g.lineJoin='round';
    g.save();g.translate(width-100,height-73);g.stroke(new Path2D('M-24 0H22M6 -17L23 0 6 17'));g.restore();
    g.lineWidth=7;g.strokeStyle=accent;g.strokeRect(0,0,width,height);
  }
  const map=texture(width,height,paint);
  const mesh=mount(root,'Visita · '+item.title,map,w,h,pose,.064);
  mesh.userData.portalId=item.id;
  if(description)mesh.userData.description=description;
  const image=new Image();
  image.onload=()=>{
    if(mesh.parent!==root)return;
    paint(map.image.getContext('2d'),image);
    map.needsUpdate=true;
    mesh.userData.preview=src;
  };
  image.src=src;
  return mesh;
}

function gathering(root,profile){
  const map=texture(1152,448,g=>{
    const fill=g.createLinearGradient(0,0,1152,448);
    fill.addColorStop(0,'#122338');fill.addColorStop(1,'#10464b');
    g.fillStyle=fill;g.fillRect(0,0,1152,448);
    const accent=profile.accent;
    g.strokeStyle=accent;g.lineWidth=11;g.lineCap='round';
    g.save();g.translate(204,224);
    for(const r of [150,169,187]){
      g.globalAlpha=.28;g.lineWidth=2;
      g.beginPath();g.arc(0,0,r,0,2*Math.PI);g.stroke();
    }
    g.globalAlpha=1;g.lineWidth=10;
    g.stroke(new Path2D('M-105 62Q-105 5 -50 5Q5 5 5 62M-50 -14A32 32 0 1 1 -50 -78A32 32 0 1 1 -50 -14M34 6Q99 6 99 62M33 -78C84 -78 84 -14 33 -14'));
    g.restore();
    type(g,profile.heading,423,100,42,655,accent);
    type(g,'Punto de encuentro',423,183,67,663,'#fff',700);
    spatial.round(g,423,260,536,99,47,accent);
    type(g,'Abrir sala grupal   →',478,308,46,430,'#102532',700);
  });
  return mount(root,'Acceso a sala grupal',map,3.95,1.54,[-1.207,1.59,6.59,Math.PI],.075);
}

export function lobbyGallery(root,profile,publicView,bind,showRear,meet){
  const gallery=profile.gallery;
  const number=(item,i)=>String(1+(gallery?gallery.order.indexOf(item.id):i)).padStart(2,'0');
  function photo(item,i,w,h,pose,description){
    let src=publicView && item.preview;
    if(item.tool==='surface' && item.id==='angel')src=publicView?'covers/artes.png':'projects/smarttwin/previews/original-photogrammetry.png';
    if(item.tool==='warehouse')src='projects/smarttwin/previews/vr-robot-dispatch.png';
    if(!src)return;
    const label=number(item,profile.stations?.includes(item.id)?profile.stations.indexOf(item.id):i);
    bind(photograph(root,item,src,label,profile.accent,w,h,pose,description),item.id);
    return true;
  }
  // Centre each row independently after filtering hidden or locked visits.
  function galleryRows(items,span,location){
    const columns=Math.ceil(items.length/2);
    const pitch=Math.min(3.14,span/columns);
    items.forEach((item,i)=>{
      const row=Math.floor(i/columns);
      const count=row?items.length-columns:columns;
      const across=(i%columns-(count-1)/2)*pitch;
      const y=items.length===1?1.79:row?1.01:2.57;
      photo(item,i,pitch-.16,1.42,location(across,y));
    });
  }
  if(showRear){
    const row=publicView && gallery?.rear;
    const title=row?.length?gallery.rearTitle:'';
    if(gallery?.wideRear){
      monumentWall(root,title);
      galleryFloor(root,'Pavimento · monumentos',profile.accent,rearBay.width,2.48,rearBay.x,rearBay.face-1.24,Math.PI);
    }
    else rearWall(root,title);
    if(row?.length){
      if(gallery.wideRear){
        galleryRows(row,11.32,(u,y)=>[rearBay.x-u,y,rearBay.face-.05,Math.PI]);
      }else{
        row.forEach((item,i)=>photo(item,i,1.30,2.25,[-1.207-(i-(row.length-1)/2)*1.48,1.53,6.56,Math.PI]));
      }
    }else if(meet && profile.id!=='salud')bind(gathering(root,profile),'meet');
  }
  const side=gallery?.side||[],dx=profile.museum?0:eastExtension;
  if(side.length && gallery.sideTitle){
    galleryFloor(root,'Pavimento · arte',profile.accent,10.24,1.84,dx+7.18,-1.71,-Math.PI/2);
    const lettering=texture(1024,152,g=>heading(g,gallery.sideTitle,1024,77,74));
    const title=mount(root,'Título de galería',lettering,4.7,.70,[dx+8.065,3.66,-1.71,-Math.PI/2]);
    title.material.transparent=true;
  }
  galleryRows(side,9.42,(u,y)=>[dx+8.04,y,-1.71+u,-Math.PI/2]);
  return (item,i)=>photo(item,i,1.12,1.58,beside[i],item.guide||profile.guide[item.id]||item.detail);
}
