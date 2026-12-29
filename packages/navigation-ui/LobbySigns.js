import * as THREE from 'three';

// Keep the authored shell and light map. All signs are local to this visit.
function texture(w,h,paint) {
  const image=document.createElement('canvas');
  image.width=w;image.height=h;
  const g=image.getContext('2d');
  const type=(text,x,y,size,color='#fff',weight=600,max=w-x-24)=>{
    g.fillStyle=color;g.font=weight+' '+size+'px "Segoe UI",Arial,sans-serif';
    g.fillText(text,x,y,max);
  };
  paint(g,type);
  const map=new THREE.CanvasTexture(image);
  map.anisotropy=4;map.encoding=THREE.sRGBEncoding;
  return map;
}

function logistics(g,index) {
  // Axonometric diagrams of a pallet, a rack and a lorry.
  const pt=(x,y,z)=>[340+(x-z)*26,306+(x+z)*11-y*28];
  function box(x,y,z,a,b,c,color){
    const A=pt(x,y+b,z),B=pt(x+a,y+b,z),C=pt(x+a,y+b,z+c),D=pt(x,y+b,z+c);
    function polygon(points,shade){
      g.beginPath();for(const p of points)g.lineTo(...p);g.closePath();g.fillStyle=color;g.fill();
      if(shade){g.fillStyle=shade;g.fill();}
    }
    polygon([B,C,pt(x+a,y,z+c),pt(x+a,y,z)],'#05233280');
    polygon([C,D,pt(x,y,z+c),pt(x+a,y,z+c)],'#03203933');
    polygon([A,B,C,D]);
  }
  const gold='#ffc659',white='#e2f1f0',teal='#3d9d9d',ink='#103443';
  const load=(x,y,z)=>{
    box(x,y,z,3.5,2.9,3.5,gold);box(x+1.5,y,z,.48,2.92,3.52,white);
    box(x+.35,y+.6,z+3.5,.81,.62,.03,white);
  };
  if(index===0){
    for(let z=0;z<9;z+=4)box(0,0,z,9,.65,1,teal);
    for(let x=0;x<9;x+=1.5)box(x,.65,0,1.32,.38,9,white);
    for(let z=1;z<=5;z+=4)for(let x=1;x<=5;x+=4)load(x,1.04,z);
    load(1,4,1);load(5,4,1);
  }else if(index===1){
    for(const x of [-1,10])box(x,0,2,.42,9,.42,teal);
    for(let y=0;y<9;y+=4){
      box(-1,y,2,11.4,.5,5,white);
      if(y<8){load(.15,y+.5,2.6);load(5,y+.5,2.6);}
    }
    for(const x of [-1,10])box(x,0,7,.42,9,.42,teal);
  }else{
    box(-2,.95,3,14,1.4,5,ink);box(-2,2.35,3,9,5.5,5,white);
    box(7.3,2.35,3,4.25,4.25,5,gold);box(7.9,4,3.25,3.7,1.86,4.8,ink);
    box(9.4,4,3.25,.33,1.86,4.83,gold);
    for(const x of [0,3,9.6]){
      for(const [r,t] of [[1.23,ink],[.52,white]]){
        g.beginPath();g.ellipse(...pt(x,1.12,8.2),r*21,r*26,-.5,0,2*Math.PI);g.fillStyle=t;g.fill();
      }
    }
  }
}

export function dressHall(root,profile,slots,meeting,assets){
  const {accent,heading,subtitle,guide}=profile;
  function sign(name,map,width,height,x,y,z,yaw=0){
    const mesh=new THREE.Mesh(new THREE.PlaneBufferGeometry(width,height),
      new THREE.MeshBasicMaterial({map,toneMapped:false}));
    mesh.name=name;mesh.position.set(x,y,z);mesh.rotation.y=yaw;root.add(mesh);return mesh;
  }
  function box(x,y,z,w,h,d,color){
    const part=new THREE.Mesh(new THREE.BoxBufferGeometry(w,h,d),new THREE.MeshBasicMaterial({color}));
    part.position.set(x,y,z);root.add(part);
  }
  const dark='#092f3b';
  // A shallow fascia over the original lettering. Keep the web monitor clear.
  sign('Bienvenida · '+heading,texture(1536,600,(g,t)=>{
    g.fillStyle=dark;g.fillRect(0,0,1536,600);g.fillStyle=accent;g.fillRect(0,0,19,600);
    t('TE DAMOS LA BIENVENIDA',80,108,53,accent,700);
    t(heading,76,296,151,'white',700,1380);
    t(subtitle,82,406,60,'#e0f4f3',400,1370);
    t('Elige una esfera para empezar',82,532,54,accent);
  }),5.85,2.14,4.62,3.43,-7.12);
  const meet=sign('Punto de encuentro',texture(1024,300,(g,t)=>{
    g.fillStyle=dark;g.fillRect(0,0,1024,300);
    t('PUNTO DE ENCUENTRO',48,96,61,accent);
    t('Abre Sala grupal para crear una sesión',48,182,45);
    t('o unirte con el código de tu equipo.',48,241,45,'#e0f4f3',400);
  }),2.52,.74,-5.095,2.64,-.84,Math.PI/2);
  meeting.push(meet);
  const team=sign('Sala grupal',texture(1024,280,(g,t)=>{
    g.fillStyle=dark;g.fillRect(0,0,1024,280);
    g.fillStyle=accent;g.fillRect(0,0,14,280);
    t('SALA GRUPAL',56,74,45,accent);
    t('Punto de encuentro',52,165,84);
    t('Pulsa aquí para reunirte con tu equipo',56,233,43,'#ebffff',400);
  }),4.12,1.12,-1.19,3.67,-7.12);
  meeting.push(team);
  box(-5.14,2.64,-.84,.07,.83,2.72,0x092d36);
  // The stand under the instrument is baked into hall.glb. Cap its two sockets.
  box(1.7,.91,-2.53,.5,.084,1.11,0x163746);
  box(1.7,.955,-2.53,.49,.012,1.09,accent);
  if(profile.id!=='artes'){
    // The gallery frames and their shadows belong to the shell. Cover their
    // entire footprint with one continuous exhibition wall, including edges.
    box(8.218,1.84,-1.71,.196,2.96,10.08,0x102b36);
    box(8.11,3.28,-1.71,.032,.044,10.08,accent);
    guide.forEach(([name,title,info],index)=>{
      const map=texture(768,672,(g,t)=>{
        g.fillStyle=dark;g.fillRect(0,0,768,672);
        t('0'+(index+1)+'    /    '+name.toUpperCase(),40,74,40,accent);
        if(profile.id==='industria'){
          g.save();g.translate(96,45);g.scale(.82,.82);logistics(g,index);g.restore();
        }
        t(title,38,518,56,'#fff',700,689);
        let line='',y=578;
        g.font='400 34px "Segoe UI",Arial,sans-serif';
        for(const word of info.split(' ')){
          if(g.measureText(line+word).width>680){t(line,40,y,34,'#dbebee',400);line='';y+=44;}
          line+=word+' ';
        }
        t(line,40,y,34,'#dbebee',400);
      });
      const z=-5.02+index*3.31;
      sign('Estación · '+name,map,3.15,2.76,8.108,1.83,z,-Math.PI/2);
      const panorama=assets?.['pano'+(index+2)+'small'];
      if(profile.id==='turismo' && panorama){
        const photo=sign('Vista · '+name,panorama,2.86,1.37,8.101,2.10,z,-Math.PI/2);
        photo.userData.sharedTexture=true;
        // These panoramas were authored for the inside of a flipped sphere.
        const uv=photo.geometry.attributes.uv;
        for(let i=0;i<uv.count;i++)uv.setY(i,1-uv.getY(i));
      }
    });
  }
  // Label the native doors above their lintels, out of the walking path.
  const doors=[['doorC',-1.86,2.85,-7.1,0],['doorB',-5.59,2.8,2.91,Math.PI/2],['doorA',4.55,2.83,6.61,Math.PI]];
  slots.forEach((item,index)=>{
    if(!item)return;
    const [id,...pose]=doors[index];
    sign('Señal · '+id,caption(item.title,index,accent),1.81,.41,...pose);
  });
}

export function caption(title,index,accent){
  return texture(512,116,(g,t)=>{
    g.fillStyle='#082b36';g.fillRect(0,0,512,116);g.fillStyle=accent;g.fillRect(0,0,9,116);
    t('0'+(index+1),27,79,57,accent);t(title,117,79,59,'#fff',700,365);
  });
}

export function portalSkin(ctx,profile,index){
  if(profile.id==='turismo')return ctx.assets['pano'+(index+2)+'small'];
  if(profile.id==='artes')return ctx.assets[['painting_rembrandt_tex','painting_sorolla_tex','painting_seurat_tex'][index]];
  return texture(1024,512,g=>{
    g.fillStyle='#134659';g.fillRect(0,0,1024,512);
    for(let i=0;i<4;i++){
      g.save();g.translate(i*256+128,240);g.strokeStyle='#ffc659';g.lineJoin='round';g.lineWidth=10;
      if(index===0){
        g.stroke(new Path2D('M-65 56V-27L0-65 65-27V56ZM-39 56V-11H39V56M-39 10H39M-39 33H39'));
      }else if(index===1){
        g.rotate(-.52);g.strokeRect(-75,-30,150,60);
        for(let x=-60;x<75;x+=20)g.strokeRect(x,-30,1,x%40?14:27);
      }else{
        g.strokeRect(-67,-50,134,88);g.stroke(new Path2D('M0 38V60M-43 60H43'));
      }
      g.restore();
    }
    g.fillStyle=profile.accent;
    for(const y of [130,345])g.fillRect(0,y,1024,9);
  });
}
