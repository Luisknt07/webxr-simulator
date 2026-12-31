import {eastExtension,lab} from './LobbyLayout.js';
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
    const {x,z,bubble,radius:r,yaw}=mount;
    if(profile.models && !model.targets[i])continue;
    solid(root,'Expositor',x,z,r+.04,1.5);
    ground(x,z,r);
    // Honed stone, an inset bronze neck and a thin backlit display top.
    const stone=linear('#c6c3b8');
    round(x,z,.06,r*.84,r*.84,.12,base);
    round(x,z,.121,r*.82,r*.82,.012,light,true);
    round(x,z,.155,r*.87,r*.78,.055,steel);
    round(x,z,.472,r*.78,r*.6,.58,stone);
    round(x,z,.775,r*.60,r*.6,.026,brass);
    round(x,z,.847,r*.59,r*.59,.12,base);
    round(x,z,.93,r*.69,r+.022,.056,steel);
    round(x,z,.969,r+.022,r+.022,.022,light,true);
    round(x,z,1.00,r+.024,r+.024,.042,base);
    round(x,z,1.023,r*.925,r*.925,.008,steel);
    if(bubble)continue;
    // Keep only the model's actual triangles selectable. Rays can pass
    // through open arches and between adjacent exhibits.
    const start=points.length;
    exhibit(0,0,i);
    // Face the aisle, including the fine details and the actual hit mesh.
    const axis=new THREE.Vector3(0,1,0);
    for(let j=start;j<points.length;j+=3){
      v.fromArray(points,j).applyAxisAngle(axis,yaw);
      points[j]=v.x+x;points[j+2]=v.z+z;
    }
    if(model.targets[i]||model.hasSample(i)){
      const piece=buildMesh(points.splice(start),colors.splice(start));
      piece.geometry.computeBoundingBox();
      piece.geometry.boundingBox.getCenter(piece.position);
      piece.geometry.translate(-piece.position.x,-piece.position.y,-piece.position.z);
      if(profile.id==='egipto')stoneFinish(piece);
      model.bind(piece,i);
    }
  }
  if(points.length)buildMesh(points.splice(0),colors.splice(0)).name='Bases de exposición';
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
    if(profile.id==='salud'){
      const ivory=linear('#f5f5eb'),teal=linear('#33cbb9'),metal=linear('#8aaebc');
      if(i===0){
        // Teaching model of a pair of lungs and the tracheal bifurcation.
        round(x,z,1.045,.21,.21,.036,base);
        round(x,z,1.17,.013,.013,.24,metal);
        for(const side of [-1,1]){
          batch(new THREE.SphereBufferGeometry(1,28,22).scale(.1,.194,.117),
            x+side*.12,1.28,z,linear(side<0?'#c55b63':'#ec8779'),new THREE.Euler(0,0,side*.19));
          box(x+.065*side,1.34,z+.105,.033,.196,.029,ivory,new THREE.Euler(0,0,side*.785));
        }
        for(let t=0;t<9;t++)round(x,z+.105,1.408+t*.018,.023,.023,.016,ivory);
      }else if(i===1){
        // Surgical luminaire on an articulated column.
        round(x,z,1.05,.215,.20,.043,ivory);
        round(x,z-.14,1.298,.022,.022,.475,metal);
        block(0,.522,-.054,.052,.046,.21,teal);
        for(const [r,d,c] of [[.237,0,ivory],[.212,.045,base],[.039,.09,teal]]){
          batch(new THREE.CylinderBufferGeometry(r,r,.055,40),x,1.38,z+d,c,new THREE.Euler(1.25,0,0));
        }
        for(let j=0;j<9;j++){
          const a=j*Math.PI*2/9;
          batch(new THREE.SphereBufferGeometry(.044,14,9),x+.15*Math.cos(a),1.40+.143*Math.sin(a),z+.082-.047*Math.sin(a),light,null,true);
        }
      }else{
        // Bedside monitor with a recessed display and physical controls.
        block(0,.18,0,.51,.35,.194,ivory);block(-.045,.18,.10,.385,.288,.019,base);
        for(const t of [0,1,2])block(.194,.10+t*.064,.105,.04,.037,.02,t===0?teal:metal);
        for(let t=0;t<76;t++){
          const k=t%38,dy=k<10||k>24?0:k<15?(k-10)*.005:k<19?.025-(k-15)*.02:k<21?-.055+(k-19)*.074:.093-(k-21)*.023;
          block(-.211+t*.0044,.17+dy,.115,.005,.012+([19,20,21].includes(k)?.066:0),.005,teal);
        }
        for(const dx of [-.12,.12])block(dx,.381,0,.025,.07,.044,metal);
        block(0,.421,0,.264,.026,.044,metal);
      }
      return;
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
      if(i===0){
        for(const side of [-1,1]){
          const roll=new THREE.Euler(0,0,side*.14);
          box(side*.136,1.061,0,.278,.016,.366,navy,roll);
          box(side*.136,1.09,0,.269,.042,.352,paper,roll);
          for(let k=0;k<12;k++)box(side*.135,1.112,k*.023-.131,.19,.002,.003,steel,roll);
        }
      }else if(i===2){
        block(0,.026,0,.41,.052,.32,paper);
        block(0,.057,0,.413,.01,.328,navy);
        for(let k=-5;k<=5;k++)block(-.196,.056,k*.027,.041,.023,.006,brass);
        box(0,1.1,.026,.295,.015,.015,orange,new THREE.Euler(0,.37,0));
      }else for(let j=0;j<4;j++){
        const spin=new THREE.Euler(0,.16*Math.sin(i+j),0);
        for(const h of [0,.065])box(x,1.033+j*.078+h,z,.36,.012,.26,[navy,orange,brass,wood][(i+j)%4],spin);
        box(x,1.065+j*.078,z,.35,.055,.24,paper,spin);
      }
    }else if(profile.id==='agropecuaria'){
      if(i===2){
        for(const side of [-1,1]){
          block(.216*side,.087,0,.023,.174,.343,wood);
          for(const h of [.044,.126])block(0,h,.159*side,.42,.07,.023,oak);
        }
        block(0,.013,0,.42,.026,.32,wood);
        for(let j=-2;j<=2;j++)for(let k=-1;k<=1;k++){
          batch(new THREE.SphereBufferGeometry(.056,14,9),x+j*.08,1.175+rand()*.035,z+k*.093,
            linear(['#ac4e23','#db7321','#e69731'][(j+2)%3]));
        }
        return;
      }
      if(i===1){
        block(0,.041,0,.62,.082,.41,wood);
        for(const dx of [-.205,0,.205])for(const dz of [-.10,.10]){
          block(dx,.087,dz,.19,.014,.181,base);
          for(const side of [-1,1]){
            batch(new THREE.SphereBufferGeometry(1,10,7).scale(.038,.111,.029),
              x+dx+.039*side,1.2+rand()*.096,z+dz,linear(side<0?'#729a43':'#408553'),new THREE.Euler(0,0,-side*.49));
          }
        }
        return;
      }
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
  foliage(7.42,-6.47,1.95);
  foliage(11.23,-6.44,1.5);
  foliage(10.83,3.06,1.6);
  if(profile.museum)foliage(-4.84,6.02,1.18);
  else foliage(profile.studioWall?.span<4?5.94:1.99,-6.48,1.18);
  // Lounge against the name wall, outside the side aisle.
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
    // Keep the lounge out of the video and gallery approaches.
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
    const {web,span}=profile.studioWall;
    box(web.position[0],2.14,-7.16,span,4.28,.14,base);
  }
  box(-5.38,2.08,-.85,.66,4.16,3.32,base);
  const identity=profile.studioWall?.identity||{x:4.60,width:6.42};
  box(identity.x,2.14,-7.19,identity.width,4.28,.10,wood);
  if(profile.id!=='artes'&&!profile.museum)box(eastExtension+8.21,2.06,-1.71,.2,4.12,10.24,base);
  // The short return is a separate measuring bay with full-size samples.
  const [bx,,bz]=lab.position;
  box(bx,11/6,3.833,3,11/3,.089,base);
  if(profile.studioWall.board.bench){
    const body=solid(root,'Mesa de medición',bx,bz,1.10,.84,.58);
    body.userData.lobbyBench=true;
    ground(bx,bz,.56);
  }
  // A suspended oak raft links the conference area to the extended gallery.
  // All baffles and light profiles share the existing vertex-colour batch.
  const trim=linear('#202c35'),oak=linear('#b28155'),led=linear('#fff1d5');
  box(3.46,4.37,-.85,16.74,.10,4.02,trim);
  for(let j=0;j<66;j++){
    const x=-4.68+j*.25;
    box(x,4.23,-.85,.138,.213,3.92,oak.clone().multiplyScalar(.8+rand()*.36));
  }
  for(const z of [-2.84,1.14]){
    box(3.46,4.21,z,16.74,.205,.09,trim);
    box(3.46,4.099,z,16.74,.021,.044,led,null,true);
  }
  // Recessed hexagonal absorbers and offset warm-white underside diffusers.
  for(let j=0;j<7;j++){
    const cx=1.13+j*1.41,cz=-.85+(j%2?.407:-.407);
    roundHex(cx,cz,4.06,.919,.106,trim);
    roundHex(cx,cz,4.00,.856,.019,j%3?led:light,true);
    roundHex(cx,cz,3.988,.817,.022,steel);
  }
  function roundHex(x,z,y,r,h,c,on=false){
    batch(new THREE.CylinderBufferGeometry(r,r,h,6),x,y,z,c,new THREE.Euler(0,Math.PI/6,0),on);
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
