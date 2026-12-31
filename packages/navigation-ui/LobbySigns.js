import * as THREE from 'three';
import spatial from '../render-three/src/SpatialPanel.cjs';
import {eastExtension} from './LobbyLayout.js';
import {interior} from './LobbyInterior.js';

// All maps except the catalogue photos belong to this visit.
export function texture(w,h,paint){
  const image=document.createElement('canvas');
  image.width=w;image.height=h;
  const g=image.getContext('2d');
  paint(g);
  const map=new THREE.CanvasTexture(image);
  map.anisotropy=4;map.encoding=THREE.sRGBEncoding;
  return map;
}

export function type(g,text,x,y,size,max,color='#fff',weight=600){
  g.font=weight+' '+size+'px "Segoe UI",Arial,sans-serif';
  g.textBaseline='middle';g.fillStyle=color;g.fillText(text,x,y,max);
}

export function timber(g,w,h,pitch){
  // A veneer with saw cuts, variation in the grain and pools of cove light.
  let seed=374;
  const rand=()=>((seed=seed*16807%2147483647)/2147483647);
  g.fillStyle='#241b1b';g.fillRect(0,0,w,h);
  for(let x=0;x<w;x+=pitch){
    const shade=33+rand()*8;
    g.fillStyle='hsl(27,34%,'+shade+'%)';g.fillRect(x,0,pitch*.84,h);
    g.fillStyle='#ffdeab65';g.fillRect(x,0,1,h);
    for(let j=0;j<12;j++){
      g.fillStyle=rand()>.5?'#210d0719':'#edbf9920';
      g.fillRect(x+rand()*pitch*.8,rand()*h,rand()*2,rand()*h);
    }
  }
  const grad=g.createLinearGradient(0,0,0,h);
  for(const [k,c] of [[0,'#fff4ca'],[.03,'#ffdb91a6'],[.17,'#e9993f13'],[.87,'#0d0c1c60'],[1,'#0d0c1cd4']])grad.addColorStop(k,c);
  g.fillStyle=grad;g.fillRect(0,0,w,h);
  for(const x of [w*.2,w*.8]){
    const light=g.createRadialGradient(x,-50,12,x,-50,w*.33);
    light.addColorStop(0,'#ffeab48c');light.addColorStop(1,'#ffd89b00');
    g.fillStyle=light;g.fillRect(0,0,w,h);
  }
}

function crest(g,id,x,y,size,color){
  g.save();g.translate(x,y);g.scale(size/100,size/100);
  g.strokeStyle=color;g.lineWidth=5;g.lineJoin='round';g.lineCap='round';
  if(id==='egipto'){
    g.stroke(new Path2D('M-49 30L-10 -33L28 30ZM-10 -33L-4 30M15 8L30 -16L53 30H28M-49 41H53'));
  }else if(id==='industria'){
    g.stroke(new Path2D('M0 -45L40 -23V23L0 45 -40 23V-23ZM-40 -23L0 0 40 -23M0 0V45M-20 -34L20 -11V9'));
  }else if(id==='agropecuaria'){
    g.stroke(new Path2D('M0 45V-6Q-2 -43 39 -43Q43 -4 0 -5M0 21Q-43 20 -42 -19Q0 -20 0 21'));
  }else if(id==='alimentos'){
    g.stroke(new Path2D('M-5 -17C-54 -44 -49 26 -17 43L0 39 17 43C49 26 54 -44 -5 -17M0 -17Q-1 -45 27 -44Q27 -19 0 -17'));
  }else if(id==='salud'){
    g.stroke(new Path2D('M-13 -40 H13 V-13 H40 V13 H13 V40 H-13 V13 H-40 V-13 H-13 Z'));
  }else if(id==='educacion'){
    g.stroke(new Path2D('M0 -20Q-12 -35 -44 -32V31Q-12 28 0 41Q12 28 44 31V-32Q12 -35 0 -20V41'));
  }else if(id==='artes'){
    g.stroke(new Path2D('M-14 16Q-16 4 -8 -2L36 -39Q45 -43 40 -34L6 12Q1 19 -14 16ZM-14 16C-35 12 -23 35 -42 38 Q-3 44 -4 18M-7 -2L7 10'));
  }else{
    g.beginPath();g.arc(0,0,43,0,Math.PI*2);g.stroke();
    g.beginPath();g.ellipse(0,0,20,43,0,0,Math.PI*2);g.stroke();
    g.stroke(new Path2D('M-42 0H42M-34 -25Q0 -14 34 -25M-34 25Q0 14 34 25'));
  }
  g.restore();
}

function signature(profile,inset){
  return texture(1536,1024,g=>{
    timber(g,1536,1024,21);
    // The lettering is painted directly onto the architectural finish.
    g.textAlign='center';g.shadowColor='#0f0909';g.shadowBlur=12;g.shadowOffsetY=8;
    crest(g,profile.id,768,inset?115:172,inset?106:147,'#fff6dc');
    type(g,profile.heading,768,inset?241:350,inset?100:132,1340,'#fffaf1',650);
    g.shadowOffsetY=3;
    type(g,profile.subtitle,768,inset?342:479,inset?43:51,1370,'#fff3d9',500);
    g.shadowBlur=0;g.shadowOffsetY=0;
    if(inset){
      g.fillStyle='#231f22';g.fillRect(92,396,1352,422);
      g.fillStyle='#ffe5b6';g.fillRect(98,402,1340,410);
    }else{
      g.fillStyle=profile.accent;g.fillRect(563,560,410,5);
    }
    g.fillStyle='#201f24';g.fillRect(0,989,1536,35);
    g.fillStyle='#ffdfaf';g.fillRect(0,985,1536,4);
  });
}

// Felt panels, narrow oak returns and reflected light over the working surfaces.
function acoustic(g,w,h){
  const bg=g.createLinearGradient(0,0,0,h);
  for(const [k,c] of [[0,'#718083'],[.12,'#37464e'],[.6,'#24313a'],[1,'#111c24']])bg.addColorStop(k,c);
  g.fillStyle=bg;g.fillRect(0,0,w,h);
  for(let y=0;y<h+160;y+=160)for(let x=-80;x<w+160;x+=160){
    g.save();g.translate(x,y);g.rotate((x+y)%320===80?0:Math.PI);
    g.fillStyle='#07121d26';g.fill(new Path2D('M-80 -80L80 -80L-80 80Z'));
    g.lineWidth=1.3;g.strokeStyle='#d8ecfa14';g.strokeRect(-80,-80,160,160);g.restore();
  }
  for(const x of [0,w-31]){
    g.save();g.translate(x,0);timber(g,31,h,10);g.restore();
    g.fillStyle='#ffe8bc';g.fillRect(x?x-5:33,28,3,h-62);
  }
  g.fillStyle='#141d24';g.fillRect(0,h-36,w,36);
  g.fillStyle='#fad6a0';g.fillRect(0,h-38,w,2);
}

// The two walls meet at the same height. The workshop owns the actual
// display, board, measuring tools and controls in front of these fittings.
function studioWalls(surface,layout,accent){
  const web=layout.web,board=layout.board;
  const title=(g,x,y,text,width,size)=>{
    g.save();g.textAlign='center';g.shadowColor='#25170d';g.shadowBlur=9;g.shadowOffsetY=4;
    type(g,text,x,y,size,width,'#fff7e6',700);g.restore();
  };
  const pixels=Math.round(layout.span*1024/4.28);
  const video=texture(pixels,1024,g=>{
    acoustic(g,pixels,1024);
    const x=pixels/2,y=1024-web.position[1]*1024/4.28;
    const w=web.width*pixels/layout.span,h=web.width*9/16*1024/4.28;
    g.save();g.shadowColor='#110d09';g.shadowBlur=40;g.shadowOffsetY=14;
    spatial.round(g,x-w/2-27,y-h/2-27,w+54,h+54,45,'#161d26');
    g.restore();
    spatial.round(g,x-w/2-17,y-h/2-17,w+34,h+34,38,accent);
    spatial.round(g,x-w/2-13,y-h/2-13,w+26,h+26,35,'#0d1925');
    g.save();g.translate(x,Math.round((y-h/2)/2));
    const scale=Math.min(1,pixels/788);g.scale(scale,scale);
    title(g,36,0,'Sala de vídeo',530,61);
    g.fillStyle=accent;g.fill(new Path2D('M-222 -24V24L-182 0Z'));
    g.restore();
    g.fillStyle='#1b232c';g.fillRect(0,989,pixels,35);
    g.fillStyle='#ffdfaf';g.fillRect(0,985,pixels,4);
  });
  surface('Marco · sala de vídeo',video,layout.span,4.28,web.position[0],2.14,-7.082);
  if(board.bench){
    const wall=texture(1100,1024,g=>{
      acoustic(g,1100,1024);
      title(g,550,107,'Pizarra',790,64);
      spatial.round(g,127,285,846,677,27,'#12212d');
      g.fillStyle=accent;g.fillRect(449,163,202,4);
    });
    surface('Taller · pizarra',wall,4.60,4.28,-4.075,2.14,-4.88,Math.PI/2);
    const [x]=board.bench.position;
    // One metre at world scale. The worktop has the same calibration.
    const rule=texture(1152,1408,g=>{
      acoustic(g,1152,1408);
      title(g,576,174,'Medición',848,90);
      title(g,576,258,'Compara las piezas con el metro',910,42);
      g.save();g.translate(576,521);
      g.strokeStyle='#c6e9ef';g.lineWidth=5;g.lineJoin='round';
      g.stroke(new Path2D('M-214 -52H46L214 -141H-46ZM-214 -52V100H46L214 11V-141M46 100V-52'));
      g.strokeStyle=accent;
      g.stroke(new Path2D('M-214 130V178M46 130V178M-214 154H46M-190 142L-214 154L-190 166M22 142L46 154L22 166'));
      g.restore();
      g.fillStyle=accent;g.fillRect(384,761,384,5);
      g.textAlign='center';
      for(let j=0;j<=20;j++){
        const x=384+j*19.2;
        g.fillStyle=accent;g.fillRect(x-1.5,764,3,j%5?20:38);
        if(j%5===0)type(g,String(j*5),x,835,31,84);
      }
      type(g,'cm',839,835,30,52,accent);
    });
    surface('Taller · medición',rule,3,11/3,x,11/6,3.78,Math.PI);
    return;
  }
  // The dedicated museum reception retains the original compact layout.
  const wall=texture(1100,1024,g=>{
    timber(g,1100,1024,24);
    const bx=(7.18+board.position[2])*1100/4.60;
    const mx=bx+(board.width/2+.68)*1100/4.60;
    // In this wall's camera space the board is on the right.
    const left=1100-mx,right=1100-bx;
    title(g,right,130,'Pizarra',604,74);
    title(g,right,196,'Diapositivas   ·   Web   ·   Compartir',550,31);
    title(g,left,149,'Medición',300,60);
    spatial.round(g,right-337,333,674,632,21,'#152334');
    spatial.round(g,left-134,333,268,487,21,'#152334');
    // Use the same metre as the bench. One major tick every 25 cm.
    const metre=1100/4.60;
    g.save();g.translate(left,0);
    g.fillStyle=accent;g.fillRect(-metre/2,376,metre,3);
    for(let i=0;i<=20;i++)g.fillRect((i/20-.5)*metre-1,378,2,i%5?12:29);
    g.textAlign='center';
    type(g,'0',-115,430,24,42);type(g,'50',0,430,24,55);
    type(g,'100 cm',90,430,24,82);
    g.lineWidth=3;g.strokeStyle='#c7e3e5';
    g.stroke(new Path2D('M-84 496H28L83 466H-29L-84 496V550H28L83 520V466M28 496V550'));
    g.strokeStyle=accent;g.stroke(new Path2D('M-84 565V581M28 565V581M-84 573H28'));
    g.restore();
    g.fillStyle='#1b232c';g.fillRect(0,989,1100,35);
    g.fillStyle='#ffdfaf';g.fillRect(0,985,1100,4);
  });
  surface('Taller · pizarra y medición',wall,4.60,4.28,-4.075,2.14,-4.88,Math.PI/2);
}

function wallSurface(root){
  return function surface(name,map,w,h,x,y,z,yaw=0,r=0){
    const mesh=new THREE.Mesh(r?spatial.geometry(w,h,r):new THREE.PlaneBufferGeometry(w,h),
      r?spatial.material(map,{depthWrite:true,alphaTest:.1}):new THREE.MeshBasicMaterial({map,toneMapped:false}));
    mesh.name=name;mesh.position.set(x,y,z);mesh.rotation.y=yaw;root.add(mesh);return mesh;
  };
}

export function dressStudio(root,profile){
  studioWalls(wallSurface(root),profile.studioWall,profile.accent);
}

export function dressHall(root,profile,assets,face,mounts,publicView,model){
  const {accent}=profile,surface=wallSurface(root);
  // The monitor and the whiteboard remain usable on the left of the logo.
  const inset=profile.id==='artes'||profile.id==='turismo'||!!profile.gallery?.side.length;
  const photo=profile.mural || (profile.id==='industria'
    ? publicView?'cover.jpg':'modules/turismo/assets/smart-twin-cover.jpg'
    : 'covers/'+profile.id+'.jpg');
  function print(w,h,x,y,z,yaw){
    const map=new THREE.TextureLoader().load(photo,tex=>{
      const ratio=(tex.image.width/tex.image.height)/(w/h);
      tex.repeat.set(Math.min(1,1/ratio),Math.min(1,ratio));
      tex.offset.set((1-tex.repeat.x)/2,(1-tex.repeat.y)/2);
    });
    map.encoding=THREE.sRGBEncoding;map.anisotropy=4;
    return surface('Mural · '+profile.heading,map,w,h,x,y,z,yaw);
  }
  const {x,width}=profile.studioWall.identity;
  surface('Identidad · '+profile.id,signature(profile,inset),width,4.28,x,2.14,-7.13);
  if(inset)print(width*.865,1.66,x,1.743,-7.115,0);
  dressStudio(root,profile);
  const west=Math.PI/2;
  // The ticker chassis and bird are baked into Hello. Wrap the whole recess.
  surface('Punto de encuentro',texture(768,960,g=>timber(g,768,960,17)),3.33,4.16,-5.04,2.08,-.85,west);
  // The group entrance sits above the dedicated 16:9 screen and its handles.
  const meet=surface('Sala grupal',texture(1152,188,g=>{
    spatial.paint(g,1152,188,{radius:27,fill:'#152638',stroke:'#93ebdb'});
    g.fillStyle=accent;g.fillRect(42,40,7,108);
    type(g,'Mesa de trabajo',82,93,54,603);
    spatial.round(g,733,36,378,116,25,'#a4eddb');
    type(g,'Sala grupal   →',763,93,44,315,'#102233',700);
  }),2.65,.433,-4.90,2.99,-.85,west,.062);
  if(profile.id!=='artes'){
    // A single, continuous backlit photo instead of a row of instructional posters.
    surface('Revestimiento de la galería',texture(1536,640,g=>timber(g,1536,640,16)),10.24,4.12,eastExtension+8.10,2.06,-1.71,-west);
  }
  if(profile.id!=='artes' && !profile.gallery?.side.length){
    surface('Marco de luz',texture(512,192,g=>{
      g.fillStyle='#302a25';g.fillRect(0,0,512,192);
      g.fillStyle='#ffe4b8';g.fillRect(2,2,508,188);
    }),9.51,3.18,eastExtension+8.065,1.94,-1.71,-west);
    const tourism=profile.id==='turismo' && !profile.mural;
    const view=tourism?surface('',assets.pano5small,9.37,3.05,eastExtension+8.045,1.94,-1.71,-west)
      : print(9.37,3.05,eastExtension+8.045,1.94,-1.71,-west);
    view.name='Ventana · '+profile.heading;
    if(tourism){
      view.userData.sharedTexture=true;
      const uv=view.geometry.attributes.uv;
      for(let i=0;i<uv.count;i++)uv.setY(i,.5-(uv.getY(i)-.5)*.65);
    }
    for(const z of [-3.28,-.14]){
      const seam=new THREE.Mesh(new THREE.BoxBufferGeometry(.075,3.11,.046),new THREE.MeshBasicMaterial({color:0x191e25}));
      seam.position.set(eastExtension+8.024,1.94,z);root.add(seam);
    }
  }
  // Panoramic glazing on the new façade. The hall already owns this
  // landscape. Crop a rectilinear portion without mutating the tour texture.
  function windowView(x,z,yaw,w,h,asset){
    if(!asset)return;
    const pane=surface('Mirador',asset,w,h,x,h/2+.19,z,yaw);
    pane.userData.sharedTexture=true;
    const uv=pane.geometry.attributes.uv;
    for(let i=0;i<uv.count;i++)uv.setXY(i,.5+(uv.getX(i)-.5)*.42,.5-(uv.getY(i)-.5)*.84*h/w);
    const trim=new THREE.MeshBasicMaterial({color:0x202b32});
    for(const u of [-.5,-.26,.26,.5]){
      const post=new THREE.Mesh(new THREE.BoxBufferGeometry(Math.abs(u)===.5?.107:.038,h+.01,.087),trim);
      post.rotation.y=yaw;post.position.copy(pane.position);post.translateX(w*u);
      root.add(post);
    }
  }
  windowView(9.8,-7.075,0,3.96,3.92,assets.pano3small);
  if(model.rearDoor){
    // Surround the native blue doorway, leaving its entire opening and hit
    // surface uncovered. The companion print remains a separate control.
    const header=texture(1080,286,g=>{
      acoustic(g,1080,286);
      g.textAlign='center';
      type(g,model.rearDoor.title,540,127,88,948,'#fff5df',650);
      g.fillStyle=accent;g.fillRect(442,215,196,5);
    });
    surface('Dintel · '+model.rearDoor.title,header,4.42,1.17,4.45,3.68,6.625,Math.PI);
    const post=texture(512,960,g=>timber(g,512,960,19));
    for(const [x,w] of [[2.90,1.32],[5.92,1.48]]){
      surface('Jamba · '+model.rearDoor.title,post,w,3.10,x,1.55,6.677,Math.PI);
    }
  }
  if(!model.westDoor)windowView(-5.52,3.85,west,4.78,2.35,assets.pano5small);
  stoneFloor(surface);
  interior(root,profile,face,mounts,model);
  return meet;
}

// Close an unused recess across the baked frame and the previous pictogram.
// Share one veneer texture between all closed recesses in the same room.
export function sealRecess(root,index,veneer,gallery,row){
  if(row){
    // Back the whole alcove up to the window sill. Leave the area above
    // each model free for its interactive label.
    const map=texture(1536,768,g=>{
      timber(g,1536,768,22);
      g.fillStyle='#1a2532';g.fillRect(0,732,1536,36);
      g.fillStyle='#ffdca3';g.fillRect(0,728,1536,4);
    });
    const wall=new THREE.Mesh(new THREE.BoxBufferGeometry(5.16,2.71,.14),new THREE.MeshBasicMaterial({map,toneMapped:false}));
    wall.position.set(-5.65,1.355,3.84);wall.rotation.y=Math.PI/2;
    wall.name='Revestimiento de pared';
    root.add(wall);
    return veneer;
  }
  const [x,z,yaw]=[[-2.14,-7.118,0],[-5.58,3.2,Math.PI/2],[4.83,6.61,Math.PI]][index];
  const wayfinding=gallery?.wideRear && (index===0?gallery.side.length:gallery.rear.length);
  const map=wayfinding?texture(768,1152,g=>{
    timber(g,768,1152,24);
    g.textAlign='center';g.shadowColor='#29190e';g.shadowBlur=9;g.shadowOffsetY=3;
    const label=index===0?gallery.sideTitle:gallery.rearTitle;
    type(g,label,384,478,64,690,'#fff6df');
    g.strokeStyle='#fff6df';g.lineWidth=10;g.lineCap='round';g.lineJoin='round';
    g.translate(384,590);if(index===1)g.scale(-1,1);
    g.stroke(new Path2D('M-75 0H75M36 -39L75 0 36 39'));
  }):veneer||texture(384,576,g=>timber(g,384,576,12));
  const height=index===1?2.71:2.88;
  const panel=new THREE.Mesh(new THREE.BoxBufferGeometry(1.92,height,.14),new THREE.MeshBasicMaterial({map,toneMapped:false}));
  panel.position.set(x,height/2,z);panel.rotation.y=yaw;panel.translateZ(-.07);
  panel.name='Revestimiento de pared';
  root.add(panel);
  return wayfinding?veneer:map;
}

// The old speaker, angel and cliff badges are faces of the baked shell.
// Replace those badges at their exact locations instead of adding headers.
export function jamb(root,index,title,accent,hasPhoto){
  const positions=[[-2.648,1.355,-7.189,0],[-5.64,1.295,3.707,Math.PI/2],[5.342,1.355,6.654,Math.PI]];
  const [x,y,z,yaw]=positions[index];
  const map=texture(480,348,g=>{
    spatial.paint(g,480,348,{radius:30,fill:'#172435'});
    g.textAlign='center';
    if(hasPhoto){
      g.strokeStyle=accent;g.lineWidth=26;g.lineCap='round';g.lineJoin='round';
      g.stroke(new Path2D('M121 174H355M265 90L355 174 265 258'));
      return;
    }
    type(g,'0'+(index+1),240,108,122,410,accent);
    if(title==='Bodega Industrial'){
      type(g,'Bodega',240,203,62,415);
      type(g,'Industrial',240,270,62,415);
    }else type(g,title,240,246,68,415);
  });
  const badge=new THREE.Mesh(spatial.geometry(hasPhoto ? .29 : .48,.348,.03),spatial.material(map,{depthWrite:true,alphaTest:.1}));
  badge.position.set(x,y,z);badge.rotation.y=yaw;badge.name='Acceso · '+title;
  root.add(badge);
  return badge;
}

export function caption(title,index,accent,info){
  return texture(640,148,g=>{
    spatial.paint(g,640,148,{radius:32,fill:'#15222f',stroke:'#b3bdc9'});
    type(g,String(index+1).padStart(2,'0'),21,71,54,73,accent);
    type(g,title,110,70,62,401);
    spatial.round(g,534,31,84,84,42,accent);
    if(info){g.textAlign='center';type(g,'i',576,72,64,61,'#102532',700);}
    else type(g,'→',545,67,67,61,'#102532',700);
  });
}

export function portalSkin(ctx,profile,index){
  if(profile.id==='turismo')return ctx.assets['pano'+(index+2)+'small'];
  if(profile.id==='artes')return ctx.assets[['painting_rembrandt_tex','painting_sorolla_tex','painting_seurat_tex'][index]];
  return texture(1024,512,g=>{
    g.fillStyle='#134659';g.fillRect(0,0,1024,512);
    for(let i=0;i<4;i++){
      g.save();g.translate(i*256+128,246);g.strokeStyle='#ffda82';g.lineJoin='round';g.lineWidth=10;
      if(index===0){
        crest(g,profile.id,0,0,168,profile.accent);
      }else if(index===1){
        g.rotate(-.52);g.strokeRect(-75,-30,150,60);
        for(let x=-60;x<75;x+=20)g.strokeRect(x,-30,1,x%40?14:27);
      }else{
        g.strokeRect(-67,-50,134,88);g.stroke(new Path2D('M0 38V60M-43 60H43'));
      }
      g.restore();
    }
  });
}

function stoneFloor(surface){
  // A single translucent stone finish preserves the daylight baked into
  // the native floor. The original floor remains the walking surface.
  const depth=13.91,width=13.97+eastExtension;
  const h=1024,w=Math.round(h*width/depth);
  const finish=texture(w,h,g=>{
    const pitch=h*1.32/depth;
    for(let i=0;i<w/pitch;i++)for(let j=0;j<h/pitch;j++){
      g.fillStyle=['#d2c4af24','#afa79f22','#d4cabb25'][(i+2*j)%3];
      g.fillRect(i*pitch,j*pitch,pitch,pitch);
      g.strokeStyle='#222c391d';g.lineWidth=1;
      g.strokeRect(i*pitch,j*pitch,pitch,pitch);
    }
    const shade=g.createLinearGradient(0,0,0,h);
    for(const [k,c] of [[0,'#101523c9'],[.08,'#131a2800'],[.29,'#15192700'],[.42,'#15213734'],[.54,'#19213422'],[.65,'#141d2600'],[.94,'#0e162200'],[1,'#1221318c']])shade.addColorStop(k,c);
    g.fillStyle=shade;g.fillRect(0,0,w,h);
    g.clearRect(0,0,1.56*h/depth,3.14*h/depth);
    g.clearRect(w-5.2*h/depth,h-2.83*h/depth,w,h);
  });
  const floor=surface('Pavimento · piedra',finish,width,depth,1.31+eastExtension/2,.004,-.25);
  floor.rotation.x=-Math.PI/2;
  floor.material.transparent=true;floor.material.depthWrite=false;
  floor.renderOrder=-2;
}
