import * as T from 'three';
import {BufferGeometryUtils} from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export const V=(x=0,y=0,z=0)=>new T.Vector3(x,y,z);
export const color=hex=>new T.Color(hex).convertSRGBToLinear();
export function canvasMap(w,h,draw){
  const image=document.createElement('canvas');
  image.width=w;image.height=h;
  draw?.(image.getContext('2d'),w,h);
  const map=new T.CanvasTexture(image);
  map.encoding=T.sRGBEncoding;map.anisotropy=4;
  return map;
}
function grain(type){
  let seed=77;
  const rnd=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296);
  const map=canvasMap(512,512,(g,w,h)=>{
    const pixels=g.createImageData(w,h),data=pixels.data;
    for(let y=0;y<h;y++)for(let x=0;x<w;x++){
      const i=(y*w+x)*4;
      const a=x*.012272,b=y*.012272;
      const streak=14*a+.6*Math.sin(4*b+2*a)+Math.sin(b+a*3)+.3*Math.cos(3*b-2*a);
      const v=type==='oak'?219+13*Math.sin(streak)+8*Math.sin(6*streak)+7*Math.cos(22*a)+22*rnd():
        type==='cloth'?193+Math.cos(128*a)*14+Math.cos(128*b)*16+32*rnd():
        213+rnd()*17+1.7*Math.cos(5*a+Math.sin(3*b))+1.3*Math.sin(7*b);
      data[i]=data[i+1]=data[i+2]=v;data[i+3]=255;
    }
    g.putImageData(pixels,0,0);
    if(type==='stone'){
      for(let i=0;i<6500;i++){
        g.fillStyle=rnd()<.5?'#ffffff55':'#26283019';g.fillRect(w*rnd(),h*rnd(),rnd()*3,rnd()*3);
      }
      g.strokeStyle='#9c9e9c';g.strokeRect(0,0,w,h);
    }
  });
  map.wrapS=map.wrapT=T.RepeatWrapping;
  map.repeat.set(...(type==='stone'?[8,9]:type==='oak'?[2,1]:[3,3]));
  return map;
}

// Analytic fillet normals keep the large planar faces flat, even on very thin rails.
function rounded(w,h,d,r){
  if(!r)return new T.BoxBufferGeometry(w,h,d);
  r=Math.min(r,w*.49,h*.49,d*.49);
  const geo=new T.BoxBufferGeometry(2,2,2,5,5,5);
  const {position:p,normal:n}=geo.attributes;
  const u=V(),q=V();
  for(let i=0;i<p.count;i++){
    u.fromBufferAttribute(p,i);
    q.set(Math.sign(u.x),Math.sign(u.y),Math.sign(u.z));
    u.sub(q.clone().multiplyScalar(.2)).normalize();
    n.setXYZ(i,u.x,u.y,u.z);
    p.setXYZ(i,q.x*(w/2-r)+r*u.x,q.y*(h/2-r)+r*u.y,q.z*(d/2-r)+r*u.z);
  }
  return geo;
}

export function roomKit(root,bind){
  let clinical=false;
  const palette=new Map(),textures=new Map(),bindings=new Map();
  function mat(key){
    if(key.isMaterial)return key;
    if(palette.has(key))return palette.get(key);
    const [hex,type]=key.split('/');
    const opts={color:color(hex).multiplyScalar(clinical&&type!=='lit'?.59:1)};
    if(type&&['oak','stone','cloth'].includes(type)){
      if(!textures.has(type))textures.set(type,grain(type));
      opts.map=textures.get(type);
      opts.bumpMap=opts.map;opts.bumpScale=type==='cloth'?.002:.0007;
    }
    const m=type==='lit'?new T.MeshBasicMaterial(opts):new T.MeshPhongMaterial({...opts,
      specular:color(type==='metal'?'#abc4cb':type==='cloth'?'#14191c':'#454649'),shininess:type==='metal'?54:21});
    palette.set(key,m);return m;
  }
  function add(parent,obj,x,y,z){
    obj.position.set(x,y,z);parent.add(obj);return obj;
  }
  const group=(par,x=0,y=0,z=0)=>add(par,new T.Group(),x,y,z);
  const mesh=(par,g,m,x=0,y=0,z=0)=>add(par,new T.Mesh(g,mat(m)),x,y,z);
  const box=(par,m,x,y,z,w,h,d,r=0)=>mesh(par,rounded(w,h,d,r),m,x,y,z);
  const cyl=(par,m,x,y,z,r,h,r2=r,sides=28)=>mesh(par,new T.CylinderBufferGeometry(r,r2,h,sides),m,x,y,z);
  const orb=(par,m,x,y,z,a,b=a,c=a)=>mesh(par,new T.SphereBufferGeometry(1,28,18).scale(a,b,c),m,x,y,z);
  function tube(par,m,path,r,segments=32){
    const curve=new T.CatmullRomCurve3(path.map(p=>V(...p)));
    return mesh(par,new T.TubeBufferGeometry(curve,segments,r,9,false),m);
  }
  function panel(par,map,x,y,z,w,h,transparent=false){
    const m=new T.MeshBasicMaterial({map,transparent,depthWrite:!transparent});
    return mesh(par,new T.PlaneBufferGeometry(w,h),m,x,y,z);
  }
  function sign(par,text,x,y,z,w,h,tint='#e1fffb'){
    const map=canvasMap(1024,128,(g,W,H)=>{
      g.font='600 76px Segoe UI, sans-serif';g.fillStyle=tint;g.textAlign='center';
      g.fillText(text,W*.5,H*.7,W*.96);
    });
    return panel(par,map,x,y,z,w,h,true);
  }
  function shadow(par,x,z,w,d,y=.006){
    if(!textures.has('ao'))textures.set('ao',canvasMap(128,128,g=>{
      const f=g.createRadialGradient(64,64,0,64,64,64);
      f.addColorStop(0,'#071a27bd');f.addColorStop(.6,'#02112250');f.addColorStop(1,'#09132300');
      g.fillStyle=f;g.fillRect(0,0,128,128);
    }));
    const m=panel(par,textures.get('ao'),x,y,z,w,d,true);m.rotation.x=-Math.PI/2;
    return m;
  }
  function solid(x,y,z,w,h,d){
    const o=box(root,new T.MeshBasicMaterial({colorWrite:false,depthWrite:false}),x,y,z,w,h,d);
    o.userData.editorCollisionBody=true;o.name='Límite de la sala';return o;
  }
  function pick(m,id){
    bind(m,'clinic');bindings.set(m,id);return m;
  }
  // Merge only static siblings. Keep animated groups, selection and collisions independent.
  function batch(node){
    const batches=new Map();
    for(const o of node.children){
      if(!o.isMesh||bindings.has(o)||o.userData.editorCollisionBody||o.material.transparent)continue;
      if(!batches.has(o.material))batches.set(o.material,[]);
      batches.get(o.material).push(o);
    }
    for(const [material,items] of batches){
      if(items.length<2)continue;
      const geometries=items.map(o=>{
        o.updateMatrix();const g=o.geometry.index?o.geometry.toNonIndexed():o.geometry.clone();
        g.applyMatrix(o.matrix);return g;
      });
      const geometry=BufferGeometryUtils.mergeBufferGeometries(geometries);
      geometries.forEach(g=>g.dispose());
      if(geometry){
        items.forEach(o=>{node.remove(o);o.geometry.dispose();});
        mesh(node,geometry,material);
      }
    }
  }
  function shell(hospital){
    clinical=hospital;
    const floor=box(root,hospital?'#dce4e3/stone':'#334a5b/stone',0,-.061,0,10,.12,10);
    floor.name='Suelo clínico';floor.userData.editorBehaviors=[{type:'teleport',enabled:true}];floor.userData.editorCollisionBody=true;
    const wall=hospital?'#edede6':'#213441';
    for(let i=0;i<4;i++){
      const wallNode=group(root);wallNode.rotation.y=Math.PI*i/2;
      box(wallNode,wall,0,2,-5.06,10.1,4,.12);
      box(wallNode,hospital?'#6d8990':'#0e1925',0,.08,-4.98,10,.16,.04);
      box(wallNode,'#ffe9cf/lit',0,3.83,-4.97,10,.032,.04);
      const even=i%2===0;
      solid(-5*Math.sin(i*Math.PI/2),2,-5*Math.cos(i*Math.PI/2),even?10:.1,4,even?.1:10);
    }
    box(root,hospital?'#f4f8f7':'#172733',0,4.06,0,10,.12,10);
    root.add(new T.HemisphereLight(0xfff8ed,0x9eb5cc,hospital?.29:.48));
    const fill=new T.PointLight(0xe2f6ff,hospital?.48:.7,9);
    add(root,fill,2,3.5,2);
  }
  return {root,mat,add,group,mesh,box,cyl,orb,tube,panel,sign,shadow,solid,pick,batch,bindings,shell};
}
