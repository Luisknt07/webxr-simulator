// Local STWIN preview. Read only the explicitly selected PLY and its camera
// photographs. Never resolve URLs, user markup or media outside this file.
import * as THREE from 'three';
import {GaussianSurface} from '../../packages/render-three/src/GaussianSurface.js';
import {developUniforms} from '../../packages/render-three/src/ScanDevelop.mjs';
import {openSource,ply} from '../../packages/render-three/workers/PointCloudReader.mjs';
import {depthSorter,packGaussians} from '../../packages/render-three/workers/GaussianReader.mjs';

const clamp=(x,a,b)=>Math.max(a,Math.min(x,b));
const vector=(a,n=3)=>Array.isArray(a)&&a.length===n&&a.every(v=>Number.isFinite(v)&&Math.abs(v)<=32);
const V=THREE.Vector3;
function add(root,tag,text){
  const el=document.createElement(tag);
  if(text)el.textContent=text;
  root.append(el);return el;
}
function control(root,label,action){
  const b=add(root,'button',label);b.type='button';b.onclick=action;return b;
}
async function readGeometry(file,signal){
  if(!file||!file.name.toLowerCase().endsWith('.ply'))throw Error('Selecciona una escena del escáner con PLY integrado.');
  const {size,get}=await openSource({file,signal});
  return ply(get,await get(0,65536),size,navigator.deviceMemory<=4?240000:700000,()=>{});
}

// A route can start facing a textureless wall. Rank the opening cameras
// by occupied screen cells, not by the raw number of points in a corner.
// The original sequence and the stored project stay untouched.
function openingView(views,position){
  const cells=new Uint16Array(16*24),p=new V(),right=new V(),up=new V();
  const stride=3*Math.max(1,Math.ceil(position.length/45000));
  let best=0,chosen=0;
  for(let i=0;i<Math.min(views.length,12);i++){
    const {pos,direction,up:vertical,lens}=views[i];
    right.crossVectors(direction,vertical).normalize();up.crossVectors(right,direction);
    cells.fill(0);
    let occupied=0;
    for(let k=0;k<position.length;k+=stride){
      p.fromArray(position,k).sub(pos);
      const z=p.dot(direction);
      if(z<.00005)continue;
      const x=8*(1+p.dot(right)/z/lens[0]),y=12*(1+p.dot(up)/z/lens[1]);
      if(x<0||y<0||x>=16||y>=24)continue;
      if(++cells[Math.floor(x)+16*Math.floor(y)]===2)occupied++;
    }
    const score=occupied/(1+i*.028);
    if(score>best){best=score;chosen=i;}
    if(i===0&&occupied>=cells.length*.72)return 0;
  }
  return chosen;
}

export async function previewTwin(bundle,{signal,file,geometry,start}={}){
  const {files,data:{pointCloud:scan}}=bundle;
  if(!Array.isArray(scan?.views)||!scan.views.length||scan.views.length>160||
    !scan.views.every(v=>vector(v?.pos)&&vector(v.target)))throw Error('La escena necesita cámaras guardadas.');
  const views=scan.views.map(v=>{
    const lens=vector(v.lens,2)&&v.lens.every(x=>x>=.05&&x<=3)?v.lens:[.6,.75];
    const photo=files.get(v.photo?.asset);
    return {pos:new V(...v.pos),direction:new V(...v.target).sub(new V(...v.pos)).normalize(),
      up:vector(v.photo?.up)?new V(...v.photo.up):new V(0,1,0),lens,
      photo:photo?.type.match(/^image\/(jpeg|png|webp)$/)?photo:null};
  });
  signal?.throwIfAborted();
  const dialog=add(document.body,'dialog');dialog.className='scan-twin';
  dialog.setAttribute('aria-label','Vista previa de la escena guardada');
  const head=add(dialog,'header'),title=add(head,'strong',file?.name||'Escena guardada');
  title.title=title.textContent;
  const mode=add(head,'select');mode.setAttribute('aria-label','Capa visible');
  const exit=control(head,'Cerrar',close);
  const stage=add(dialog,'section'),canvas=add(stage,'canvas'),photo=add(stage,'img');
  photo.alt='Fotografía de la cámara seleccionada';photo.hidden=true;
  const status=add(stage,'small','Leyendo el modelo local…');status.setAttribute('role','status');
  const footer=add(dialog,'footer'),bar=add(footer,'div'),nav=add(footer,'nav');
  const label=add(bar,'label','Vista'),slider=add(bar,'input');
  Object.assign(slider,{id:'scan-scrub',type:'range',min:'0',max:String(views.length-1),step:'.001'});
  label.htmlFor=slider.id;
  const prev=control(nav,'Anterior',()=>jump(Math.ceil(t)-1));
  const play=control(nav,'Recorrer',()=>{if(playing)pause();else{if(t>=views.length-1)t=0;reset();playing=true;last=performance.now();play.textContent='Pausar';draw();}});
  const next=control(nav,'Siguiente',()=>jump(Math.floor(t)+1));
  control(nav,'Centrar',reset);
  const links=add(footer,'div');
  const urls=[];
  function download(blob,name){
    const a=add(links,'a',name);a.download=blob.name;a.href=URL.createObjectURL(blob);urls.push(a.href);
  }
  if(file)download(file,'Guardar para Studio');
  if(geometry)download(geometry,'Descargar nube PLY');
  const help=add(links,'small','Escala relativa');
  const lifecycle=new AbortController();
  let renderer,surface,points,resize,frame,playing=false,last=0,loaded=false;
  let t=clamp(start??0,0,views.length-1),yaw=0,pitch=0,zoom=1,photoUrl,photoIndex;
  const world=new THREE.Scene(),camera=new THREE.PerspectiveCamera(65,1,.00005,64);
  const active=new Map();
  function close(){
    if(lifecycle.signal.aborted)return;
    lifecycle.abort();signal?.removeEventListener('abort',close);
    cancelAnimationFrame(frame);resize?.disconnect();surface?.dispose();
    points?.geometry.dispose();points?.material.dispose();renderer?.dispose();renderer?.forceContextLoss();
    if(photoUrl)URL.revokeObjectURL(photoUrl);
    urls.forEach(url=>URL.revokeObjectURL(url));dialog.close();dialog.remove();
  }
  function pause(){playing=false;last=0;play.textContent='Recorrer';draw();}
  function reset(){yaw=pitch=0;zoom=1;draw();}
  function jump(x){pause();t=clamp(x,0,views.length-1);reset();}
  function draw(){if(loaded&&!frame&&!lifecycle.signal.aborted)frame=requestAnimationFrame(render);}
  function render(now){
    frame=null;
    if(playing){
      if(last)t=Math.min(views.length-1,t+clamp(now-last,0,650)/950);
      last=now;
      if(t>=views.length-1)pause();else draw();
    }
    const i=Math.floor(t),p=views[i],q=views[i+1]||p,r=t-i;
    slider.value=t;label.textContent='Vista '+(Math.round(t)+1)+' / '+views.length;
    prev.disabled=t<=0;next.disabled=t>=views.length-1;
    const image=mode.value==='photo';
    photo.hidden=!image;canvas.hidden=image;
    if(image){
      const k=Math.round(t);
      if(k!==photoIndex){
        photoIndex=k;
        if(photoUrl)URL.revokeObjectURL(photoUrl);
        photo.removeAttribute('src');
        if(views[k].photo)photo.src=photoUrl=URL.createObjectURL(views[k].photo);
        status.textContent=views[k].photo?'Referencia fotográfica':'Esta vista no tiene foto.';
      }
      return;
    }
    const splat=mode.value==='model';
    if(surface)surface.mesh.visible=splat;
    points.visible=!splat;
    const w=stage.clientWidth,h=stage.clientHeight;
    if(!w||!h)return;
    const f=p.lens.map((x,j)=>x*(1-r)+q.lens[j]*r);
    const aspect=f[0]/f[1];
    const height=Math.min(h,w/aspect),width=height*aspect;
    const scale=Math.min(2,devicePixelRatio||1,Math.sqrt((playing||active.size?660000:1600000)/(width*height)));
    const sw=Math.round(width*scale),sh=Math.round(height*scale);
    if(canvas.width!==sw||canvas.height!==sh)renderer.setSize(sw,sh,false);
    canvas.style.width=width+'px';canvas.style.height=height+'px';
    camera.aspect=aspect;camera.fov=2*Math.atan(f[1])*180/Math.PI;camera.zoom=zoom;
    camera.position.copy(p.pos).lerp(q.pos,r);camera.up.copy(p.up).lerp(q.up,r).normalize();
    camera.lookAt(p.direction.clone().lerp(q.direction,r).add(camera.position));
    camera.rotateY(yaw);camera.rotateX(pitch);camera.updateProjectionMatrix();
    if(splat){
      surface.engine.uniforms.density.value=sh*zoom/(2*f[1]);
      surface.update(camera);
    }else points.material.size=clamp(3*scale*zoom,2,10);
    renderer.render(world,camera);
    status.textContent=splat?'Modelo 3D · '+surface.order.count.toLocaleString('es-EC')+' gaussianas':
      (geometry||!surface?'Nube 3D · ':'Centros de gaussianas · ')+points.geometry.attributes.position.count.toLocaleString('es-EC')+' puntos';
  }
  function updateZoom(f){zoom=clamp(zoom*f,1,4);draw();}
  const gap=()=>{const [a,b]=active.values();return Math.hypot(a.x-b.x,a.y-b.y);};
  canvas.onpointerdown=e=>{pause();canvas.setPointerCapture(e.pointerId);active.set(e.pointerId,e);};
  canvas.onpointermove=e=>{
    const before=active.get(e.pointerId);if(!before)return;
    const distance=active.size===2?gap():0;
    active.set(e.pointerId,e);
    if(distance>4){updateZoom(gap()/distance);return;}
    const bound=mode.value==='model'? .35 : 1.4;
    yaw=clamp(yaw+(e.x-before.x)*1.2/canvas.clientWidth,-bound,bound);
    pitch=clamp(pitch+(e.y-before.y)*1.2/canvas.clientHeight,-bound,bound);draw();
  };
  canvas.onpointerup=canvas.onpointercancel=canvas.onlostpointercapture=e=>{active.delete(e.pointerId);draw();};
  canvas.onwheel=e=>{e.preventDefault();updateZoom(Math.exp(-.001*e.deltaY));};
  mode.onchange=()=>{jump(Math.round(t));};
  slider.oninput=()=>jump(+slider.value);
  dialog.oncancel=e=>{e.preventDefault();close();};
  dialog.onkeydown=e=>e.stopPropagation();
  signal?.addEventListener('abort',close,{once:true});
  footer.hidden=mode.hidden=true;
  dialog.showModal();
  try{
    const data=await readGeometry(files.get(scan.asset),lifecycle.signal);
    const cloud=geometry?await readGeometry(geometry,lifecycle.signal):data;
    lifecycle.signal.throwIfAborted();
    const gl=canvas.getContext('webgl2',{alpha:false,antialias:false});
    if(gl){
      renderer=new THREE.WebGLRenderer({canvas,context:gl});renderer.setClearColor(0x09171e);
      if(data.gaussian){
        const {atlas,radius,palette}=packGaussians(data);
        const sort=depthSorter(data.position,radius);
        const uniforms={...developUniforms(),extent:{value:new V(...data.extent)},low:{value:new V()},high:{value:new V(1,1,1)},
          count:{value:0},cuts:{value:new Float32Array(48)},density:{value:1},exportFrustum:{value:new THREE.Vector2()}};
        const engine={world,renderer,uniforms,contacts:{scale:100},meta:{format:'PLY',antialias:!!data.antialias},
          worker:{postMessage:({axis,buffer,view})=>surface.sorted(sort(axis,buffer,view))}};
        surface=new GaussianSurface(engine,atlas,data.position.length/3,palette);
        add(mode,'option','Modelo 3D').value='model';
      }
      if(geometry){
        // The near and far extents of geometric points and gaussian centres differ.
        for(let i=0;i<cloud.position.length;i++)cloud.position[i]=(cloud.position[i]*cloud.span+cloud.center[i%3]-data.center[i%3])/data.span;
      }
      if(start==null&&!data.gaussian)t=openingView(views,cloud.position);
      const g=new THREE.BufferGeometry();
      g.setAttribute('position',new THREE.BufferAttribute(cloud.position,3));
      g.setAttribute('color',new THREE.BufferAttribute(cloud.color,3,true));
      points=new THREE.Points(g,new THREE.PointsMaterial({size:3,sizeAttenuation:false,vertexColors:true}));
      world.add(points);add(mode,'option','Puntos').value='points';
    }
    if(views.some(p=>p.photo))add(mode,'option','Fotos').value='photo';
    if(!mode.options.length)throw Error('El visor 3D requiere WebGL 2.');
    if(!gl)help.textContent='Activa WebGL 2 para ver el modelo.';
    if(lifecycle.signal.aborted)return;
    footer.hidden=mode.hidden=false;
    play.disabled=slider.disabled=views.length<2;
    resize=new ResizeObserver(draw);resize.observe(stage);loaded=true;draw();exit.focus();
  }catch(e){
    close();if(e.name!=='AbortError')throw e;
  }
}
