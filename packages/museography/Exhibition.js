import * as THREE from 'three';
import {interior} from '../navigation-ui/LobbyInterior.js';
import {eras} from './catalog.mjs';

const tau=Math.PI*2,ink='#14292f',brass='#c99559',cream='#f3e5ca';
const linear=c=>new THREE.Color(c).convertSRGBToLinear();
function canvasMap(width,height,paint){
  const canvas=document.createElement('canvas');
  canvas.width=width;canvas.height=height;
  paint(canvas.getContext('2d'));
  const tex=new THREE.CanvasTexture(canvas);
  tex.encoding=THREE.sRGBEncoding;tex.anisotropy=4;
  return tex;
}

function banner(stop,n,era,score){
  return canvasMap(1536,896,g=>{
    const grad=g.createLinearGradient(0,0,1536,870);
    grad.addColorStop(0,'#254e50');grad.addColorStop(1,'#0c1b23');
    g.fillStyle=grad;g.fillRect(0,0,1536,896);
    for(let i=0;i<48;i++){
      g.beginPath();g.ellipse(1345,410,300+i*14,110+i*10,-.98,0,tau);
      g.strokeStyle='rgba(231,191,138,.25)';g.lineWidth=2;g.stroke();
    }
    g.fillStyle='#efca93';g.fillRect(107,140,100,6);
    g.font='bold 43px sans-serif';g.fillText('M U S E O    /    0'+n,108,237);
    g.fillStyle='#fff4df';g.font='116px Georgia, serif';
    g.fillText(stop.slug==='recepcion'?'Museo Virtual':stop.object,100,410,1310);
    g.font='46px sans-serif';g.fillStyle='#d5eeee';
    g.fillText(stop.slug==='recepcion'?'Arte, historia y patrimonio':stop.medium,108,510,1300);
    g.fillStyle='#efca93';g.font='bold 41px sans-serif';
    g.fillText(stop.slug==='historia'?eras[era].title:stop.slug==='auditorio'?score:stop.title,109,764);
  });
}

// An independent display layer. Borrowed hall textures and meshes belong to
// the scene engine and must survive every change of room.
export function exhibition(ctx,stop,n,era,score){
  const hall=ctx.editorRoots.hall,root=new THREE.Group(),work=new THREE.Group();
  root.name='Museografía · '+stop.title;
  root.userData.editorRuntimeHelper=root.userData.editorNonCollidable=true;
  hall.add(root);root.add(work);
  const fittings=new THREE.Group();
  interior(fittings,{museum:true,accent:'#d5aa73'},null,[]);
  root.add(fittings);
  const maps=[],geometries=new Set(),materials=new Map();
  function mesh(parent,geometry,color,x,y,z,props){
    let mat=materials.get(color);
    if(!mat){
      mat=typeof color==='string'?new THREE.MeshPhongMaterial({color:linear(color),shininess:color===brass?65:12,...props})
        : color.isTexture?new THREE.MeshBasicMaterial({map:color,toneMapped:false}):color;
      materials.set(color,mat);
    }
    geometries.add(geometry);
    const obj=new THREE.Mesh(geometry,mat);
    obj.position.set(x,y,z);parent.add(obj);return obj;
  }
  const cube=new THREE.BoxBufferGeometry(1,1,1);
  function box(p,c,x,y,z,w,h,d){
    const o=mesh(p,cube,c,x,y,z);o.scale.set(w,h,d);return o;
  }
  const disk=(p,c,x,y,z,r,h,top=r)=>mesh(p,new THREE.CylinderBufferGeometry(top,r,h,64),c,x,y,z);
  const flat=c=>new THREE.MeshBasicMaterial({color:linear(c),toneMapped:false});
  const glow=flat('#ffe4ab'),noir=flat('#182b30');
  const poster=banner(stop,n,era,score);maps.push(poster);
  const {slug}=stop;
  const wall=slug==='auditorio';
  const signs=[];
  const placeSign=(x,y,z,w,h)=>{
    box(root,noir,x,y,z-.09,w+.14,h+.14,.14);
    signs.push(mesh(root,new THREE.PlaneBufferGeometry(w,h),poster,x,y,z));
    for(const side of [-1,1])box(root,glow,x+side*(w/2+.045),y,z,.016,h,.025);
  };
  // Cover the back-wall lettering of the original hall without covering the
  // shared screen, the whiteboard or the three doors.
  const open=slug==='recepcion'||slug==='pinturas';
  const timber=canvasMap(768,768,g=>{
    const gradient=g.createLinearGradient(0,0,0,768);
    for(const [t,c] of [[0,'#ffde9e'],[.24,'#b9855c'],[.72,'#76503a'],[1,'#392522']])gradient.addColorStop(t,c);
    g.fillStyle=gradient;g.fillRect(0,0,768,768);
    for(let x=0;x<768;x+=16){
      g.fillStyle='#20161699';g.fillRect(x,0,2,768);
      g.fillStyle='#ffffff40';g.fillRect(x+2,0,1,768);
    }
  });
  maps.push(timber);
  mesh(root,new THREE.PlaneBufferGeometry(3.33,4.16),timber,-5.02,2.08,-.85).rotation.y=Math.PI/2;
  mesh(root,new THREE.PlaneBufferGeometry(6.41,4.28),timber,4.6,2.14,-7.11);
  if(!wall)placeSign(open?4.6:5.74,2.12,-6.98,open?5.84:3.46,open?3.46:2.06);
  const shade=canvasMap(128,128,g=>{
    const gradient=g.createRadialGradient(64,64,0,64,64,64);
    gradient.addColorStop(0,'#0c1020d9');gradient.addColorStop(.55,'#10132062');gradient.addColorStop(1,'#14132100');
    g.fillStyle=gradient;g.fillRect(0,0,128,128);
  });
  maps.push(shade);
  const shadowMat=new THREE.MeshBasicMaterial({map:shade,transparent:true,depthWrite:false});
  const shadow=(x,y,z,r)=>mesh(root,new THREE.PlaneBufferGeometry(r,r),shadowMat,x,y,z).rotation.x=-Math.PI/2;
  const ambient=new THREE.HemisphereLight(0xfff5e8,0xc3d9ea,.46);
  const lamp=new THREE.SpotLight(0xffdeb2,.88,10,.81,.64);
  lamp.position.set(-.85,3.94,1.15);lamp.target=work;
  root.add(ambient,lamp);
  work.position.set(.85,1.065,-1);
  const top=1.05;
  const ring=(x,z,r)=>{
    shadow(x,.011,z,r*3.05);
    disk(root,ink,x,.48,z,r,.96,r*.967);
    disk(root,glow,x,.98,z,r*.91,.035);
    disk(root,ink,x,1.025,z,r*.94,.05);
    disk(root,brass,x,.035,z,r*1.01,.07);
  };
  if(open){
    // Leave the xylophone and the magnifier free.
    shadow(1.697,.012,-2.58,1.35);
    disk(root,ink,1.697,.41,-2.58,.39,.82,.34);
    disk(root,glow,1.697,.829,-2.58,.342,.018);
    disk(root,ink,1.697,.86,-2.58,.34,.044);
    for(const [x,z] of [[-.513,-.97],[2.107,.291]]){
      ring(x,z,.38);
      for(let j=0;j<3;j++){
        const halo=mesh(root,new THREE.TorusBufferGeometry(.24,.023,10,56),brass,x,1.37,z);
        halo.rotation.set(.2+j*.42,j*.8,0);
      }
      mesh(root,new THREE.SphereBufferGeometry(.088,20,12),glow,x,1.37,z);
    }
  }else if(wall){
    placeSign(.85,2.15,-3.26,5.35,3.1);
    for(const [x,z] of [[-.513,-.97],[1.697,-2.58],[2.107,.291]]){
      box(root,ink,x,.53,z,.5,1.06,.54);
      box(root,brass,x,1.08,z,.53,.05,.58);
    }
    for(const x of [-1.77,3.55]){
      box(root,ink,x,.27,.38,1.74,.46,.56);
      box(root,'#ad5841',x,.53,.38,1.74,.12,.56);
      box(root,'#ad5841',x,.78,.68,1.74,.62,.14);
    }
  }else{
    ring(.85,-1,2.19);
    // Brass inlay and a pale matte top under the object.
    disk(root,brass,.85,top,-1,1.85,.012);
    disk(root,'#bbad94',.85,top+.006,-1,1.79,.012);
    shadow(.85,top+.013,-1,slug==='historia'?3.3:2.05);
  }
  if(slug==='arqueologia'){
    const shape=[[0,0],[.28,0],[.3,.05],[.25,.1],[.47,.31],[.56,.57],[.545,.81],[.49,.94],[.26,1.14],[.22,1.37],[.3,1.4],[.3,1.46],[.18,1.46],[.16,1.16],[.09,.6],[0,.5]];
    const clay=canvasMap(1024,1024,g=>{
      // Lathe UVs follow the profile points rather than the object's height.
      g.fillStyle='#bf683c';g.fillRect(0,0,1024,1024);
      for(let i=0;i<1024;i+=3){
        g.fillStyle='rgba(65,22,12,'+(.04+.045*Math.sin(i*.37))+')';g.fillRect(0,i,1024,1);
      }
      for(const y of [330,415,531,561,620,700,734,810,941]){
        g.fillStyle='#48241d';g.fillRect(0,y,1024,11);
        g.fillStyle='#f3bc78';g.fillRect(0,y+11,1024,4);
      }
      for(let x=32;x<1024;x+=64){
        g.save();g.translate(x,668);g.rotate(Math.PI/4);g.fillStyle='#44241e';g.fillRect(-22,-22,44,44);
        g.fillStyle=cream;g.fillRect(-13,-13,26,26);g.fillStyle='#43231c';g.fillRect(-6,-6,12,12);g.restore();
      }
    });
    maps.push(clay);
    mesh(work,new THREE.LatheBufferGeometry(shape.map(p=>new THREE.Vector2(...p)),80),
      new THREE.MeshPhongMaterial({map:clay,shininess:18,side:THREE.DoubleSide}),0,0,0);
    for(const x of [-.41,.41])mesh(work,new THREE.TorusBufferGeometry(.25,.046,12,52),'#a54b2d',x,.975,0).scale.y=1.25;
    const glass=new THREE.MeshPhongMaterial({color:0xa5faff,transparent:true,opacity:.065,depthWrite:false,shininess:95});
    box(root,glass,.85,2.1,-1,2.1,2.08,2.1);
    for(const x of [-.2,1.9])for(const z of [-2.05,.05])box(root,brass,x,2.1,z,.022,2.08,.022);
    box(root,ink,.85,3.15,-1,2.16,.062,2.16);
    box(root,glow,.85,3.11,-1,2,.017,2);
  }
  if(slug==='esculturas'){
    disk(work,ink,0,.084,0,.57,.166);
    for(const d of [-1,1]){
      const arc=mesh(work,new THREE.TorusBufferGeometry(.76,.138,20,96,tau*.82),brass,d*.12,1,0);
      arc.rotation.set(.16,d*.76,d>0?.27:3.42);arc.scale.y=1.18;
    }
    mesh(work,new THREE.SphereBufferGeometry(.33,48,28),cream,0,1.04,0);
  }
  if(slug==='historia'){
    box(work,'#648f82',0,.074,0,2.42,.14,1.96);
    box(work,'#3494ac',0,.15,.72,2.42,.035,.34);
    if(era===0){
      for(const [x,z] of [[-.7,.11],[.01,-.51],[.74,-.06]]){
        disk(work,cream,x,.39,z,.32,.5);
        disk(work,'#9a5433',x,.83,z,.45,.4,.012);
        box(work,ink,x,.32,z+.319,.16,.35,.05);
      }
    }else{
      for(let i=0;i<3;i++)box(work,cream,0,.17+i*.08,-.175,2.1-i*.14,.1,1.43-i*.14);
      for(const x of [-.76,-.38,0,.38,.76])for(const z of [-.58,.23]){
        const h=era===1?.76:.12+Math.abs(x+z)*.42;
        disk(work,cream,x,.38+h/2,z,.072,h,.058);
        if(era===1)box(work,cream,x,1.14,z,.182,.073,.182);
      }
      if(era===1){
        box(work,cream,0,1.24,-.175,1.9,.16,1.12);
        const roof=mesh(work,new THREE.CylinderBufferGeometry(.01,.8,.42,4),'#b35937',0,1.53,-.175);
        roof.rotation.y=Math.PI/4;roof.scale.x=1.74;
      }
    }
  }
  if(slug==='temporal'){
    for(let i=-15;i<=15;i++){
      const h=1.05+.51*Math.cos(.41*i)+.32*Math.sin(.6*i);
      const piece=box(work,['#14666f','#cf7155','#edb868',cream][Math.floor((i+15)/4)%4],
        i*.082,h/2,.19*Math.cos(i*.21),.072,h,.28);
      piece.rotation.y=.52*Math.cos(.28*i);
    }
  }
  if(slug==='panorama'){
    const globe=mesh(work,new THREE.SphereBufferGeometry(.844,64,40),ctx.assets.pano1small||brass,0,.88,0);
    globe.rotation.y=1.18;
    mesh(work,new THREE.TorusBufferGeometry(.97,.032,10,96),brass,0,.88,0).rotation.z=.28;
  }
  return {work,root,
    updateScore(score){
      if(!wall)return;
      const next=banner(stop,n,era,score);
      signs[0].material.map=next;maps.push(next);
    },
    adjust(angle,scale,cool){
      work.rotation.y=angle;work.scale.setScalar(scale);
      lamp.color.setHex(cool?0xa3dcff:0xffdeb2);
      lamp.position.x=cool?2.9:-.85;
    },
    dispose(){
      hall.remove(root);
      for(const o of fittings.children){o.geometry.dispose();o.material.map?.dispose();o.material.dispose();}
      for(const geometry of geometries)geometry.dispose();
      for(const mat of materials.values())mat.dispose();
      for(const map of maps)map.dispose();
      lamp.dispose?.();
    }
  };
}
