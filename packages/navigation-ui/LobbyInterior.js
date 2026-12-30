import {solid} from './LobbyBodies.js';
import * as THREE from 'three';

// Keep permanent fittings and removable exhibits in separate colour batches.
export function interior(root,profile,consoleFace,mounts,model){
  const points=[],colors=[],v=new THREE.Vector3(),n=new THREE.Vector3();
  let seed=7823;
  const rand=()=>((seed=seed*16807%2147483647)/2147483647);
  const linear=hex=>new THREE.Color(hex).convertSRGBToLinear();
  const brass=linear(profile.accent),light=brass.clone().lerp(linear('#fff6df'),.63);
  const steel=linear('#394654'),base=linear('#162332'),wood=linear(profile.id==='artes'?'#ae7952':'#785644');
  const sun=new THREE.Vector3(-.45,.82,.4).normalize();
  function push(p,c,k){
    points.push(p.x,p.y,p.z);
    colors.push(c.r*k,c.g*k,c.b*k);
  }
  function batch(geometry,x,y,z,color,rotation,unlit=false){
    const {position,normal}=geometry.attributes,idx=geometry.index;
    for(let i=0;i<(idx?.count||position.count);i++){
      const j=idx?idx.getX(i):i;
      v.fromBufferAttribute(position,j);n.fromBufferAttribute(normal,j);
      if(rotation){v.applyEuler(rotation);n.applyEuler(rotation);}
      v.x+=x;v.y+=y;v.z+=z;
      const edge=Math.max(0,n.dot(sun));
      push(v,color,unlit?1:(.48+.68*edge+Math.pow(edge,8)*.24)*Math.min(1,.48+v.y*2));
    }
    geometry.dispose();
  }
  const box=(x,y,z,w,h,d,color,rotation,unlit)=>batch(new THREE.BoxBufferGeometry(w,h,d),x,y,z,color,rotation,unlit);
  function round(x,z,y,r,t,h,color,unlit=false){
    batch(new THREE.CylinderBufferGeometry(t,r,h,48),x,y,z,color,null,unlit);
  }
  // A soft contact shadow gives each base weight without extra lights.
  const canvas=document.createElement('canvas');canvas.width=canvas.height=128;
  const g=canvas.getContext('2d'),shade=g.createRadialGradient(64,64,0,64,64,64);
  shade.addColorStop(0,'#121323c8');shade.addColorStop(.53,'#10111f7e');shade.addColorStop(1,'#14132100');
  g.fillStyle=shade;g.fillRect(0,0,128,128);
  const shadow=new THREE.CanvasTexture(canvas);
  function ground(x,z,r){
    const s=new THREE.Mesh(new THREE.PlaneBufferGeometry(r*3.8,r*3.8),
      new THREE.MeshBasicMaterial({map:shadow,depthWrite:false,transparent:true}));
    s.rotation.x=-Math.PI/2;s.position.set(x,.009,z);root.add(s);
  }
  const firstCenter=root.children.length;
  // Inlaid slate under the exhibits, level with the walkable floor.
  const slate=document.createElement('canvas');slate.width=slate.height=768;
  const d=slate.getContext('2d'),stone=d.createLinearGradient(0,768,768,0);
  stone.addColorStop(0,'#354352');stone.addColorStop(.65,'#66717b');stone.addColorStop(1,'#929599');
  d.fillStyle=stone;d.fillRect(0,0,768,768);
  for(let i=0;i<49000;i++){
    d.fillStyle=rand()<.5?'#36495121':'#cbd2d720';
    d.fillRect(rand()*768,rand()*768,2,1);
  }
  for(const [r,color,size] of [[380,'#222735',8],[368,'#ffe3ba',3],[357,'#ffffff55',1]]){
    d.beginPath();d.arc(384,384,r,0,Math.PI*2);d.strokeStyle=color;d.lineWidth=size;d.stroke();
  }
  const map=new THREE.CanvasTexture(slate);map.encoding=THREE.sRGBEncoding;map.anisotropy=4;
  const inset=new THREE.Mesh(new THREE.CircleBufferGeometry(2.35,96),new THREE.MeshBasicMaterial({map}));
  inset.position.set(1.29,.004,-1.08);inset.rotation.x=-Math.PI/2;
  inset.name='Pavimento · estaciones';root.add(inset);
  // One shared limestone map. The UVs follow vertical courses on all façades.
  let limestone;
  function stoneFinish(piece){
    if(!limestone){
      const c=document.createElement('canvas');c.width=c.height=512;
      const g=c.getContext('2d'),img=g.createImageData(512,512);
      for(let i=0;i<img.data.length;i+=4){
        const x=(i/4)%512,y=Math.floor(i/2048);
        const strata=y+Math.sin(x*Math.PI/256)*2;
        const intensity=235+Math.sin(strata*Math.PI/8)*5+Math.sin(strata*Math.PI/32)*8+44*(rand()-.5)-(rand()<.024?64:0);
        img.data.set([intensity,intensity,intensity,255],i);
      }
      g.putImageData(img,0,0);
      for(let y=0;y<512;y+=32){
        g.fillStyle='#36211344';g.fillRect(0,y,512,1);
        for(let x=(y%64?32:0);x<512;x+=64)g.fillRect(x,y,1,32);
      }
      limestone=new THREE.CanvasTexture(c);limestone.encoding=THREE.sRGBEncoding;
      limestone.wrapS=limestone.wrapT=THREE.RepeatWrapping;limestone.anisotropy=4;
    }
    const p=piece.geometry.attributes.position,uv=[];
    for(let j=0;j<p.count;j++)uv.push((p.getX(j)+p.getZ(j))*3,p.getY(j)*3+.019);
    piece.geometry.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));
    piece.material.map=limestone;
  }
  for(const [i,mount] of mounts.entries()){
    const [x,,z,bubble]=mount;
    const r=i===1?.62:.36;
    solid(root,'Expositor',x,z,r+.04,1.5);
    ground(x,z,r);
    round(x,z,.05,r+.03,r+.03,.098,base);
    round(x,z,.11,r,r,.027,light,true);
    round(x,z,.16,r+.014,r,.073,steel);
    round(x,z,.53,r-.008,r-.008,.68,base);
    // Fluted veneer between a recessed toe and the metal rim.
    for(let j=0;j<52;j++){
      const a=j*Math.PI/26;
      box(x+Math.sin(a)*r,.523,z+Math.cos(a)*r,r*.098,.66,.02,
        wood.clone().multiplyScalar(.83+rand()*.4),new THREE.Euler(0,a,0));
    }
    round(x,z,.824,r+.03,r+.03,.25,base);
    round(x,z,.958,r+.029,r+.029,.023,light,true);
    round(x,z,.984,r+.04,r+.02,.033,steel);
    round(x,z,1.008,r*.77,r*.77,.018,brass,true);
    round(x,z,1.02,r*.735,r*.735,.013,base);
    // The three original white supports are baked into the hall mesh.
    if(bubble || (profile.models && !model.targets[i]))continue;
    // Keep only the model's actual triangles selectable. Rays can pass
    // through open arches and between adjacent exhibits.
    const start=points.length;
    exhibit(x,z,i);
    if(model.targets[i]){
      const piece=buildMesh(points.splice(start),colors.splice(start));
      piece.geometry.computeBoundingBox();
      piece.geometry.boundingBox.getCenter(piece.position);
      piece.geometry.translate(-piece.position.x,-piece.position.y,-piece.position.z);
      if(profile.id==='egipto')stoneFinish(piece);
      model.bind(piece,i);
    }
  }
  buildMesh(points.splice(0),colors.splice(0)).name='Bases de exposición';
  for(const part of root.children.slice(firstCenter))part.userData.lobbyCenter=true;
  function exhibit(x,z,i){
    const oak=linear('#ce965c'),paper=linear('#f5dfaf'),orange=linear('#f68331'),navy=linear('#17688c');
    const block=(dx,y,dz,w,h,d,c)=>box(x+dx,1.027+y,z+dz,w,h,d,c);
    function parcel(dx,y,dz,w,h,d){
      block(dx,y+h/2,dz,w,h,d,oak);
      block(dx,y+h/2,dz,.04,h+.003,d+.003,paper);
      block(dx+w*.245,y+h*.66,dz+d/2,w*.24,h*.3,.004,light);
      for(let n=0;n<6;n++)block(dx+w*(.16+n*.031),y+h*.66,dz+d/2+.003,.003,h*.23,.002,base);
    }
    if(profile.id==='egipto'){
      const stone=linear('#eecda2'),grain=linear('#b78660'),gold=linear('#ffd478');
      const pyramid=(x0,y,z0,r,t,h,c)=>batch(new THREE.CylinderBufferGeometry(t,r,h,4),
        x+x0,1.027+y+h/2,z+z0,c,new THREE.Euler(0,Math.PI/4,0));
      const destination=model.targets[i]?.id;
      if(destination==='egipto-piramide'){
        // Stepped limestone courses, shadow lines and a capstone.
        for(let j=0;j<36;j++){
          const r=.343-j*.0095;
          pyramid(0,.009*j,0,r,r-.003,.009,stone.clone().multiplyScalar(.91+rand()*.18));
        }
        pyramid(0,.324,0,.013,0,.012,gold);
        block(-.039,.058,.207,.031,.018,.009,grain);
        block(-.039,.055,.213,.015,.014,.004,base);
      }else if(destination==='egipto-abu-simbel'){
        // The colossi flank the recessed central entrance. The figures are
        // part of the same pickable, vertex-shaded mesh as the stonework.
        const cut=linear('#8b6149'),sand=linear('#e8b98a'),sunlit=linear('#ffdaaa');
        const form=(dx,y,dz,w,h,d,c,lean=0)=>{
          const shape=new THREE.SphereBufferGeometry(1,12,9).scale(w,h,d);
          batch(shape,x+dx,1.027+y,z+dz,c,new THREE.Euler(lean,0,0));
        };
        block(0,.026,0,.88,.052,.51,grain);
        block(0,.058,0,.866,.017,.496,sand);
        block(0,.239,-.14,.8,.36,.111,cut);
        block(0,.162,-.078,.101,.195,.022,base);
        for(const side of [-1,1]){
          for(let j=0;j<9;j++)block(side*.23,.093+j*.047,-.062,.357-j*.006,.047,.196-j*.011,sand.clone().multiplyScalar(.88+.14*rand()));
          block(side*.053,.15,.022,.019,.17,.05,sunlit);
        }
        block(0,.237,.02,.14,.022,.061,stone);
        block(0,.35,-.027,.142,.195,.073,sand);
        block(0,.347,.013,.063,.145,.015,cut);
        form(0,.363,.032,.022,.055,.018,stone);
        form(0,.422,.034,.019,.019,.009,gold);
        block(0,.456,-.034,.78,.013,.154,cut);
        block(0,.475,-.044,.8,.026,.156,stone);
        for(let j=-10;j<=10;j++)form(j*.035,.501,-.015,.012,.022,.013,sand);
        for(const dx of [-.305,-.135,.135,.305]){
          block(dx,.098,.119,.152,.065,.206,sand);
          block(dx,.17,.069,.134,.128,.128,grain);
          for(const side of [-1,1]){
            const k=dx+side*.031;
            form(k,.216,.125,.038,.033,.082,stone);
            form(k,.167,.177,.025,.057,.029,sand);
            form(k,.132,.193,.027,.016,.04,sunlit);
          }
          if(dx===-.135){
            form(dx,.143,.216,.065,.045,.041,stone,-.45);
            continue;
          }
          form(dx,.28,.077,.065,.079,.052,sand);
          form(dx,.319,.081,.074,.039,.05,stone);
          for(const side of [-1,1]){
            form(dx+side*.059,.28,.111,.016,.058,.021,sand,-.42);
            form(dx+side*.052,.243,.145,.015,.013,.041,stone);
            form(dx+side*.037,.368,.083,.018,.05,.035,grain);
          }
          form(dx,.375,.092,.042,.055,.045,sunlit);
          form(dx,.371,.136,.008,.011,.006,sand);
          form(dx,.413,.083,.048,.033,.052,stone);
          block(dx,.397,.131,.077,.006,.008,grain);
          block(dx,.329,.13,.014,.036,.017,sand);
          for(const side of [-1,1])form(dx+.016*side,.38,.134,.011,.003,.003,cut);
        }
      }else{
        // A recessed, painted doorway flanked by two miniature obelisks.
        block(0,.025,0,.46,.05,.37,grain);
        block(0,.225,-.069,.42,.35,.12,stone);
        block(0,.21,.002,.148,.32,.03,base);
        block(0,.404,-.064,.464,.038,.158,oak);
        block(0,.433,-.059,.48,.021,.174,gold);
        for(const side of [-1,1]){
          block(.094*side,.2,.017,.043,.313,.063,grain);
          for(let j=0;j<5;j++)block(.157*side,.12+j*.055,.001,.056,.027,.026,[navy,grain,oak][j%3]);
          pyramid(.165*side,.05,.115,.052,.031,.24,stone);
          pyramid(.165*side,.29,.115,.031,0,.05,gold);
        }
        for(let j=0;j<4;j++)block(0,.056+j*.013,.154-j*.034,.18,.014,.035,stone);
        block(0,.37,.018,.244,.032,.064,navy);
      }
    }else if(profile.id==='industria' || profile.id==='alimentos'){
      if(i===0){
        for(const dx of [-.19,0,.19])block(dx,.035,0,.065,.07,.39,wood);
        for(let j=-2;j<=2;j++)block(0,.08,j*.083,.47,.02,.073,oak);
        for(const dx of [-.111,.111])for(const dz of [-.091,.091])parcel(dx,.09,dz,.21,.18,.17);
        parcel(0,.27,0,.29,.21,.24);
      }else if(i===1){
        for(const dx of [-.4,0,.4])for(const dz of [-.18,.18])block(dx,.32,dz,.027,.64,.027,navy);
        for(const y of [.04,.31]){
          block(0,y,0,.83,.035,.39,orange);
          for(const dx of [-.2,.2])parcel(dx,y+.018,0,.32,.217,.29);
        }
        for(const dx of [-.397,.397])block(dx,.61,0,.026,.026,.375,navy);
      }else{
        for(const dx of [-.21,.21])for(const dz of [-.12,.12])block(dx,.10,dz,.037,.2,.037,steel);
        for(const dz of [-.16,.16])block(0,.2,dz,.59,.074,.026,navy);
        for(let j=-5;j<=5;j++)batch(new THREE.CylinderBufferGeometry(.023,.023,.3,12),x+j*.053,1.251,z,linear('#c6d4dc'),new THREE.Euler(Math.PI/2,0,0));
        parcel(.055,.247,0,.23,.19,.206);
      }
    }else if(profile.id==='educacion'){
      for(let j=0;j<4;j++){
        const spin=new THREE.Euler(0,.16*Math.sin(i+j),0);
        for(const h of [0,.065])box(x,1.033+j*.078+h,z,.36,.012,.26,[navy,orange,brass,wood][(i+j)%4],spin);
        box(x,1.065+j*.078,z,.35,.055,.24,paper,spin);
      }
    }else if(profile.id==='agropecuaria'){
      round(x,z,1.155,.14,.2,.255,linear('#be7754'));
      round(x,z,1.28,.215,.215,.04,wood);
      for(let j=0;j<14;j++){
        const a=j*2.4;
        batch(new THREE.SphereBufferGeometry(1,10,7).scale(.046,.19,.066),x+.13*Math.cos(a),1.41+.1*rand(),z+.13*Math.sin(a),
          linear(['#54844b','#90b347','#2b6641'][j%3]),new THREE.Euler(0,-a,-.88*rand(),'YXZ'));
      }
    }else{
      round(x,z,1.07,.22,.22,.085,wood);
      batch(new THREE.TorusKnotBufferGeometry(.206,.048,80,9),x,1.432,z,brass,new THREE.Euler(0,i,.24));
    }
  }
  // Reception desk, with a bevel behind the panel instead of a floating card.
  if(consoleFace){
    const {x,y,z}=consoleFace.position;
    solid(root,'Atril',x,z,1.14,1.48,.38,consoleFace.rotation.y);
    ground(x,z,.44);
    round(x,z,.042,.39,.35,.082,steel);
    round(x,z,.088,.313,.313,.012,light,true);
    round(x,z,.101,.292,.284,.02,base);
    box(x,.445,z,.225,.71,.097,steel,new THREE.Euler(0,consoleFace.rotation.y,0));
    const back=v.set(0,0,-.061).applyEuler(consoleFace.rotation).add(consoleFace.position);
    box(back.x,back.y,back.z,1.228,.86,.085,base,consoleFace.rotation);
  }
  // Slim recessed reveal across the gallery. Leave the easel area free.
  function foliage(x,z,h){
    solid(root,'Maceta',x,z,.31,.73);
    ground(x,z,.41);
    round(x,z,.28,.23,.31,.55,linear('#d0c6b5'));
    round(x,z,.55,.318,.318,.045,linear('#e7ddc6'));
    round(x,z,.578,.294,.294,.018,base);
    for(let i=0;i<30;i++){
      const a=i*2.4,reach=.16+rand()*.4,top=h*(1.02-reach*.8)*(.8+.33*rand());
      const blade=linear(['#317361','#568d64','#759867','#39735a'][i%4]);
      const leaf=(u,k)=>{
        const width=.082*k*Math.sin(u*Math.PI),r=.12+reach*u*u;
        return new THREE.Vector3(x+r*Math.cos(a)-width*Math.sin(a),
          .57+top*(u+Math.sin(Math.PI*u)*.46)-.028*Math.abs(k),z+r*Math.sin(a)+width*Math.cos(a));
      };
      for(const k of [-1,1])for(let j=0;j<7;j++){
        const a=j/7,b=(j+1)/7;
        for(const [u,s] of [[a,0],[a,k],[b,k],[a,0],[b,k],[b,0]]){
          push(leaf(u,s),blade,(.4+u*.72)*(k===1?.8:1.25));
        }
      }
    }
  }
  // Leave a clear line of sight to the entrance guide and the whiteboard.
  foliage(7.27,-6.17,1.9);
  if(profile.museum)foliage(-4.84,6.02,1.18);
  else foliage(1.99,-6.48,1.18);
  // Lounge against the name wall, outside the central exhibits and side aisle.
  if(!profile.museum){
    const linen=linear('#86b2af'),velvet=linear('#33636c'),oak=linear('#dcab77');
    function sofa(x,z,yaw,seats){
      const width=.74*seats+.32, c=Math.cos(yaw),s=Math.sin(yaw);
      solid(root,'Sofá',x,z,width,.84,.89,yaw);
      function cushion(dx,y,dz,w,h,d,r,tone,lean=0,roll=0){
        const geo=new THREE.BoxBufferGeometry(w,h,d,6,6,6),{position,normal}=geo.attributes;
        // Project the edge bands onto a rounded shell with continuous normals.
        const core=new THREE.Vector3(w/2-r,h/2-r,d/2-r),low=core.clone().negate();
        for(let j=0;j<position.count;j++){
          v.fromBufferAttribute(position,j);
          for(const axis of ['x','y','z']){
            const limit=core[axis]+r;
            if(Math.abs(v[axis])>limit*.2)v[axis]=Math.sign(v[axis])*(limit-1.5*(limit-Math.abs(v[axis]))/limit*r);
            else v[axis]=0;
          }
          n.copy(v).clamp(low,core);
          v.sub(n).normalize();
          normal.setXYZ(j,v.x,v.y,v.z);
          n.addScaledVector(v,r);position.setXYZ(j,n.x,n.y,n.z);
        }
        batch(geo,x+dx*c+dz*s,y,z-dx*s+dz*c,tone,new THREE.Euler(lean,yaw,roll,'YXZ'));
      }
      for(const sign of [-1,1]){
        ground(x+sign*width*.21*c,z-sign*width*.21*s,.62);
        const dx=sign*(width/2-.13);
        for(const dz of [-.32,.32])round(x+dx*c+dz*s,z-dx*s+dz*c,.09,.026,.047,.17,oak);
        cushion(dx,.436,0,.234,.47,.88,.08,velvet);
      }
      cushion(0,.197,0,width-.12,.09,.82,.042,oak);
      cushion(0,.274,0,width,.14,.91,.064,velvet);
      for(let i=0;i<seats;i++){
        const dx=(i-(seats-1)/2)*(width-.48)/seats,b=(width-.48)/seats-.008;
        cushion(dx,.408,.081,b,.16,.72,.076,linen);
        cushion(dx,.614,-.29,b,.53,.229,.092,linen,-.16);
      }
      for(const sign of [-1,1])cushion(sign*(width/2-.475),.655,.004,.36,.36,.145,.069,
        sign===1?brass:linear('#f9e6bf'),-.25,-.18*sign);
    }
    // The east gallery's marked walking strip starts at x=6.26 m.
    sofa(4.02,-6.48,0,3);
    sofa(5.47,-4.75,-1.81,2);
    // Low nesting tables and a ceramic vase with a small spray of leaves.
    for(const [x,z,r,h] of [[4.05,-5.02,.51,.39],[3.34,-4.58,.29,.305]]){
      solid(root,'Mesa de centro',x,z,r,h+.05);
      ground(x,z,r);
      round(x,z,h/2,r*.64,r*.48,h,base);
      round(x,z,h-.047,r*.91,r*.91,.018,brass);
      round(x,z,h,r,r,.08,oak);
    }
    round(4.05,-5.02,.524,.095,.061,.19,linear('#f4e7cf'));
    for(let i=0;i<7;i++){
      const a=i*2.4;
      const leaf=new THREE.SphereBufferGeometry(1,7,5);
      leaf.scale(.041,.15,.019);
      batch(leaf,4.05+.043*Math.sin(a),.675,-5.02+.043*Math.cos(a),linear(i%2?'#498967':'#83ba77'),
        new THREE.Euler(.46+i*.084,a,0,'YXZ'));
    }
  }
  // Give the slatted screens a solid edge, including the deep ticker recess.
  if(profile.studioWall){
    box(-4.15,2.14,-3.33,.13,4.28,1.50,base);
    box(-1.37,2.14,-7.16,5.52,4.28,.14,base);
  }
  box(-5.38,2.08,-.85,.66,4.16,3.32,base);
  box(4.60,2.14,-7.19,6.42,4.28,.10,wood);
  if(profile.id!=='artes'&&!profile.museum)box(8.21,2.06,-1.71,.2,4.12,10.24,base);
  // Thin light tracks above the portal area, never at the user's eye level.
  for(const [r,y,width,color] of [[2.37,3.96,.066,steel],[2.37,3.905,.038,light],[2.18,3.96,.014,brass]]){
    batch(new THREE.TorusBufferGeometry(r,width,8,96),.89,y,-.98,color,new THREE.Euler(Math.PI/2,0,0),color!==steel);
  }
  // Hang the ring from a cross rail under the skylight (underside at 5.44 m).
  box(.89,5.397,-.98,4.99,.086,.086,steel);
  for(const dx of [-2.37,2.37]){
    box(.89+dx,4.68,-.98,.014,1.44,.014,steel);
  }
  function buildMesh(vertices,tints){
    const geom=new THREE.BufferGeometry();
    geom.setAttribute('position',new THREE.Float32BufferAttribute(vertices,3));
    geom.setAttribute('color',new THREE.Float32BufferAttribute(tints,3));
    const mesh=new THREE.Mesh(geom,new THREE.MeshBasicMaterial({vertexColors:THREE.VertexColors,side:THREE.DoubleSide}));
    root.add(mesh);
    return mesh;
  }
  buildMesh(points,colors).name='Recepción · mobiliario';
}
