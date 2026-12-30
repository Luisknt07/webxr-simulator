import * as THREE from 'three';
import spatial from '../render-three/src/SpatialPanel.cjs';
import {texture,timber,type} from './LobbySigns.js';

// The three recesses in hall.glb face north, west and south respectively.
// Place the photographic surface just inside the illuminated frame.
const doorFaces=[[-1.86,1.435,-7.14,0],[-5.60,1.38,2.92,Math.PI/2],[4.55,1.42,6.60,Math.PI]];
const rear=[-1.207,1.595,6.65,Math.PI];

function mount(root,name,map,w,h,[x,y,z,yaw],radius=0){
  const mesh=new THREE.Mesh(radius?spatial.geometry(w,h,radius):new THREE.PlaneBufferGeometry(w,h),
    spatial.material(map,{transparent:false,depthWrite:true}));
  mesh.name=name;mesh.rotation.y=yaw;mesh.position.set(x,y,z);
  root.add(mesh);
  return mesh;
}

function heading(g,text,w,y,size){
  if(!text)return;
  g.save();g.shadowColor='#160d08';g.shadowOffsetY=4;g.shadowBlur=9;g.textAlign='center';
  type(g,text,w/2,y,size,w*.9,'#fff7e6',650);
  g.restore();
}

export function rearWall(root,title){
  // Cover the full aperture and its baked trim only while the mural is inactive.
  mount(root,'Revestimiento posterior',texture(1024,512,g=>{
    timber(g,1024,512,16);heading(g,title,1024,50,39);
  }),6.18,3.15,rear);
}

function drawTitle(g,title,w,h){
  let size=55,lines;
  do{
    g.font='bold '+size+'px "Segoe UI",Arial,sans-serif';
    lines=[''];
    for(const word of title.split(' ')){
      const row=lines.length-1;
      const line=(lines[row]+' '+word).trim();
      if(lines[row] && g.measureText(line).width>w-76)lines.push(word);
      else lines[row]=line;
    }
    if(lines.length<=3 || size<=38)break;
    size-=3;
  }while(true);
  for(const [i,line] of lines.entries())type(g,line,38,h-169-(lines.length-1-i)*size*1.1,size,w-76,'#fff',700);
}

// Use catalogue previews only. Text and the hit area are ready even if an
// image fails to decode. Never repaint a texture after a room switch.
function photograph(root,item,src,number,accent,w,h,pose){
  const width=512,height=Math.round(width*h/w);
  function paint(g,image){
    g.fillStyle='#153543';g.fillRect(0,0,width,height);
    if(image){
      const scale=Math.max(width/image.width,(height-108)/image.height);
      const dw=image.width*scale,dh=image.height*scale;
      g.drawImage(image,(width-dw)/2,(height-108-dh)/2,dw,dh);
    }
    const fade=g.createLinearGradient(0,height-415,0,height-105);
    fade.addColorStop(0,'#06142100');fade.addColorStop(.62,'#071825d9');fade.addColorStop(1,'#071825');
    g.fillStyle=fade;g.fillRect(0,height-415,width,415);
    spatial.round(g,27,28,108,76,22,'#071825ec');
    type(g,number,51,65,49,63,accent,700);
    drawTitle(g,item.title,width,height);
    spatial.round(g,36,height-112,width-72,78,39,accent);
    type(g,'Entrar',73,height-76,42,253,'#102532',700);
    g.strokeStyle='#102532';g.lineWidth=6;g.lineCap='round';g.lineJoin='round';
    g.save();g.translate(width-100,height-73);g.stroke(new Path2D('M-24 0H22M6 -17L23 0 6 17'));g.restore();
    g.lineWidth=7;g.strokeStyle=accent;g.strokeRect(0,0,width,height);
  }
  const map=texture(width,height,paint);
  const mesh=mount(root,'Visita · '+item.title,map,w,h,pose,.064);
  mesh.userData.portalId=item.id;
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
  function photo(item,i,w,h,pose){
    let src=publicView && item.preview;
    if(item.tool==='surface' && item.id==='angel')src=publicView?'covers/artes.png':'projects/smarttwin/previews/original-photogrammetry.png';
    if(item.tool==='warehouse')src='projects/smarttwin/previews/vr-robot-dispatch.png';
    if(!src)return;
    const label=number(item,i);
    bind(photograph(root,item,src,label,profile.accent,w,h,pose),item.id);
    return true;
  }
  if(showRear){
    rearWall(root,publicView && gallery?.rear.length ? gallery.rearTitle : '');
    if(gallery?.rear.length && publicView){
      const row=gallery.rear;
      row.forEach((item,i)=>photo(item,i,1.30,2.25,[-1.207-(i-(row.length-1)/2)*1.48,1.53,6.56,Math.PI]));
    }else if(meet)bind(gathering(root,profile),'meet');
  }
  const side=gallery?.side||[];
  if(side.length && gallery.sideTitle){
    const lettering=texture(1024,152,g=>heading(g,gallery.sideTitle,1024,77,86));
    const title=mount(root,'Título de galería',lettering,4.7,.70,[8.065,3.25,-1.71,-Math.PI/2]);
    title.material.transparent=true;
  }
  side.forEach((item,i)=>photo(item,i,1.34,2.30,[8.01,1.55,-1.71+(i-(side.length-1)/2)*1.51,-Math.PI/2]));
  return (item,i)=>photo(item,i,1.13,1.97,doorFaces[i]);
}
