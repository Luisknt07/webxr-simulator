'use strict';

const THREE=require('three');
const movies=require('./LocalVideo.cjs');
const {videoPanorama}=require('../render-three/src/PanoramaTexture.js');
const tour=require('../project-model/shared/panorama-tour.cjs');
const rad=Math.PI/180;
const clamp=(v,a,b)=>Math.min(b,Math.max(a,v));
const round=v=>Math.round(v*10)/10;

// Author and visitor use the same sphere orientation. A ray through the exact
// canvas pixel yields world longitude and latitude, even near the seam.
module.exports=function viewport(host,onPick=()=>{},onView=()=>{}){
  const renderer=new THREE.WebGLRenderer({antialias:true});
  const scene=new THREE.Scene(),camera=new THREE.PerspectiveCamera(72,1,.01,100);
  const surface=new THREE.Mesh(new THREE.SphereBufferGeometry(50,64,40).scale(-1,1,1),new THREE.MeshBasicMaterial({toneMapped:false}));
  surface.rotation.y=-Math.PI/2;
  scene.add(surface);
  renderer.outputEncoding=THREE.sRGBEncoding;
  renderer.setPixelRatio(Math.min(devicePixelRatio,1.5));
  const canvas=renderer.domElement;
  host.prepend(canvas);
  const ray=new THREE.Raycaster(),v=new THREE.Vector3();
  let request,clip;
  function clearSource(){
    request?.abort();request=null;
    surface.material.map?.dispose();surface.material.map=null;
    if(clip){movies.release(clip);clip=null;}
  }
  let serial=0,pins=[],origin,view={yaw:0,pitch:0},loaded=false;
  function draw(){
    camera.rotation.set(view.pitch*rad,-view.yaw*rad,0,'YXZ');
    camera.updateMatrixWorld();
    if(loaded)renderer.render(scene,camera);
    for(const {p,b} of pins){
      const y=p.yaw*rad,a=p.pitch*rad;
      v.set(Math.sin(y)*Math.cos(a),Math.sin(a),-Math.cos(y)*Math.cos(a)).project(camera);
      b.hidden=!loaded||v.z>1||Math.abs(v.x)>1||Math.abs(v.y)>1;
      b.style.left=50*(1+v.x)+'%';b.style.top=50*(1-v.y)+'%';
    }
    onView(view);
  }
  const observer=new ResizeObserver(()=>{
    const {clientWidth:w,clientHeight:h}=host;
    if(w&&h){
      renderer.setSize(w,h,false);
      camera.aspect=w/h;camera.updateProjectionMatrix();draw();
    }
  });
  observer.observe(host);
  const pointers=new Map();
  const point=e=>({id:e.pointerId,x:e.clientX,y:e.clientY});
  function distance(){
    const [a,b]=pointers.values();
    return Math.max(1,Math.hypot(a.x-b.x,a.y-b.y));
  }
  canvas.onpointerdown=e=>{
    if(!loaded||e.button!==0||pointers.size>=2)return;
    canvas.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId,point(e));
    origin=pointers.size===2?{gap:distance()}:{...point(e),...view};
  };
  canvas.onpointermove=e=>{
    if(!pointers.has(e.pointerId))return;
    pointers.set(e.pointerId,point(e));
    if(pointers.size===2){
      const gap=distance();zoom(gap/origin.gap);origin.gap=gap;
      return;
    }
    const dx=e.clientX-origin.x,dy=e.clientY-origin.y;
    if(!origin.moved&&Math.hypot(dx,dy)<5)return;
    origin.moved=true;
    const units=2*Math.tan(camera.fov*rad/2)/camera.zoom/canvas.clientHeight/rad;
    view={yaw:tour.offset(origin.yaw-dx*units),pitch:clamp(origin.pitch+dy*units,-85,85)};
    draw();
  };
  function release(e){
    if(!pointers.delete(e.pointerId))return;
    const tap=origin.id===e.pointerId&&!origin.moved&&e.type==='pointerup';
    // A lifted finger after zooming must never place a hotspot in Studio.
    origin=pointers.size?{...pointers.values().next().value,...view,moved:true}:null;
    if(!tap)return;
    const r=canvas.getBoundingClientRect();
    ray.setFromCamera({x:2*(e.clientX-r.left)/r.width-1,y:1-2*(e.clientY-r.top)/r.height},camera);
    const d=ray.ray.direction;
    onPick({yaw:round(Math.atan2(d.x,-d.z)/rad),pitch:round(clamp(Math.asin(d.y)/rad,-85,85))});
  }
  canvas.onpointerup=canvas.onpointercancel=canvas.onlostpointercapture=release;
  canvas.onwheel=e=>{e.preventDefault();zoom(Math.exp(-Math.sign(e.deltaY)*.14));};
  function zoom(scale){camera.zoom=clamp(camera.zoom*scale,.85,4);camera.updateProjectionMatrix();draw();}
  return {
    zoom,draw,canvas,
    // Draw and copy in the same frame. WebGL can clear the backbuffer
    // immediately after presentation. Editor pins live outside this canvas.
    async cover(){
      if(!loaded||!canvas.width||!canvas.height)throw Error('Espera a que se abra la panorámica.');
      const shot=document.createElement('canvas');
      const w=Math.min(canvas.width,canvas.height*1.6),h=w/1.6,scale=Math.min(640/w,1);
      shot.width=Math.round(w*scale);shot.height=Math.round(h*scale);
      draw();
      shot.getContext('2d').drawImage(canvas,(canvas.width-w)/2,(canvas.height-h)/2,w,h,0,0,shot.width,shot.height);
      const blob=await new Promise(resolve=>shot.toBlob(resolve,'image/jpeg',.93));
      if(!blob)throw Error('No se pudo crear la portada.');
      return new File([blob],'portada-'+Date.now()+'.jpg',{type:blob.type});
    },
    reset(){camera.zoom=1;camera.updateProjectionMatrix();view={yaw:0,pitch:0};draw();},
    pins(items){pins=items;draw();},
    center(p){view={yaw:p.yaw,pitch:p.pitch};draw();},
    get view(){return {yaw:round(view.yaw),pitch:round(view.pitch)};},
    async load(url,initial,isMovie,native){
      const token=++serial;
      pointers.clear();origin=null;loaded=false;canvas.hidden=true;
      clearSource();
      let texture,video;
      try{
        if(native){
          const {ctx,item}=native;
          request=new AbortController();
          await ctx.roomAssets.prepareRoom(item.id,new THREE.Group(),{signal:request.signal});
          if(serial!==token)return;
          // The editor uses the same left-eye texture and longitude as the visitor.
          texture=ctx.assets[item.native===0?'stereopanoR':'pano'+(item.native+1)].clone();
          texture.needsUpdate=true;
        }else if(isMovie){
          request=new AbortController();
          video=await movies.open(url,request.signal);
          if(serial!==token){movies.release(video);return;}
          texture=videoPanorama(video,renderer,()=>renderer.render(scene,camera));
          clip=video;
        }else{
          const img=new Image();img.src=url;await img.decode();
          if(serial!==token)return;
          tour.checkSize(img.naturalWidth,img.naturalHeight);
          texture=new THREE.Texture(img);
          texture.encoding=THREE.sRGBEncoding;texture.generateMipmaps=false;
          texture.minFilter=THREE.LinearFilter;texture.needsUpdate=true;
        }
      }catch(error){
        if(video)movies.release(video);
        if(serial===token)throw isMovie?error:Error('No se pudo abrir esta foto. Comprueba el archivo.');
        return;
      }
      surface.scale.x=native?-1:1;
      surface.rotation.y=native?0:-Math.PI/2;
      surface.material.map=texture;surface.material.needsUpdate=true;
      loaded=true;view=initial;camera.zoom=1;camera.updateProjectionMatrix();
      canvas.hidden=false;draw();return video;
    },
    dispose(){
      serial++;observer.disconnect();clearSource();surface.geometry.dispose();
      surface.material.dispose();renderer.dispose();renderer.forceContextLoss?.();
    }
  };
};
