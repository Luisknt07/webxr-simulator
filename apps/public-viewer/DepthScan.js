import {saveScene} from '../../packages/scene-capture/ScanScene.mjs';
import surface from '../../packages/scene-capture/CaptureSurface.cjs';
import {readDepth,DepthMap,cloudPoints,depthBudget} from '../../packages/scene-capture/PointFusion.mjs';
import {previewPly} from '../../packages/scene-capture/PreviewDepth.mjs';
import {unique} from '../../packages/scene-capture/ScanStore.mjs';
import {pointView} from './LivePointCloud.js';

// Sample the camera only from the active XR frame. The camera texture is
// owned by the browser. Copy to a small framebuffer owned by the scanner.
function colors(gl,session){
  const binding=new XRWebGLBinding(session,gl);
  const program=gl.createProgram();
  const shaders=[
    [gl.VERTEX_SHADER,`#version 300 es
    out vec2 uv;
    void main(){
      vec2 p=vec2(gl_VertexID==1?2.:0.,gl_VertexID==2?2.:0.);
      uv=vec2(p.x,1.-p.y);
      gl_Position=vec4(2.*p-1.,0.,1.);
    }`],
    [gl.FRAGMENT_SHADER,`#version 300 es
    precision mediump float;
    in vec2 uv;uniform sampler2D camera;out vec4 rgba;
    void main(){rgba=texture(camera,uv);}`]
  ];
  for(const [type,source] of shaders){
    const shader=gl.createShader(type);
    gl.shaderSource(shader,source);gl.compileShader(shader);
    gl.attachShader(program,shader);gl.deleteShader(shader);
  }
  gl.linkProgram(program);
  if(!gl.getProgramParameter(program,gl.LINK_STATUS))return;
  const buffer=gl.createFramebuffer(),target=gl.createTexture();
  let pixels,w,h;
  return (view,width,height)=>{
    if(!view.camera)return;
    const texture=binding.getCameraImage(view.camera);
    if(!texture)return;
    gl.bindFramebuffer(gl.FRAMEBUFFER,buffer);
    if(w!==width||h!==height){
      w=width;h=height;pixels=new Uint8Array(w*h*4);
      gl.bindTexture(gl.TEXTURE_2D,target);
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);
      gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,w,h,0,gl.RGBA,gl.UNSIGNED_BYTE,null);
      gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,target,0);
    }
    gl.useProgram(program);gl.viewport(0,0,w,h);
    gl.bindTexture(gl.TEXTURE_2D,texture);
    gl.drawArrays(gl.TRIANGLES,0,3);
    gl.readPixels(0,0,w,h,gl.RGBA,gl.UNSIGNED_BYTE,pixels);
    gl.bindTexture(gl.TEXTURE_2D,null);
    gl.bindFramebuffer(gl.FRAMEBUFFER,null);
    if(gl.getError()===gl.NO_ERROR)return pixels;
  };
}

function download(scan){
  const ply=previewPly(cloudPoints(scan),scan.size??scan.count,true);
  surface.download(ply,'escaneo-espacial.ply','application/octet-stream');
}

export function depthLibrary(project,{node,button,strip,stop}){
  let available=false;
  const open=button(strip,'3D AR',()=>{stop();library();});
  open.name='scan-ar';open.title='Nubes 3D del sensor de profundidad';
  function refresh(){
    const n=project.project.depthModels?.length||0;
    open.hidden=!available&&!n;
    open.textContent=n?'AR · '+n:'3D AR';
  }
  refresh();
  if(window.isSecureContext&&navigator.xr?.isSessionSupported&&window.XRWebGLLayer)
    navigator.xr.isSessionSupported('immersive-ar').then(ok=>{available=ok;refresh();}).catch(()=>{});
  function library(){
    const panel=node('dialog',undefined,document.body);panel.className='scan-options scan-spatial';
    node('h2','Nube espacial en vivo',panel);
    node('p','Usa la posición y profundidad que proporciona el dispositivo. Da pasos cortos y mantén la cámara estable. Cada sesión se guarda como una nube independiente en este navegador.',panel);
    const useColor=node('input',undefined,node('label','Añadir color de la cámara si está disponible ',panel));
    useColor.type='checkbox';useColor.checked=true;
    const note=node('p','',panel);note.setAttribute('role','status');
    const begin=button(panel,'Iniciar con profundidad',()=>launch(useColor.checked));
    begin.className='primary';begin.name='start-depth';
    begin.disabled=!available||project.project.done;
    if(!available)note.textContent='Este navegador no ofrece realidad aumentada. Puedes ver y exportar las nubes guardadas.';
    else if(project.project.done)note.textContent='Reabre el proyecto para agregar otra nube.';
    const list=node('div',undefined,panel);list.className='scan-routes';
    const canvas=node('canvas',undefined,panel);
    const viewer=pointView(canvas);canvas.hidden=true;
    let scan,selected,version=0;
    const save=button(panel,'Descargar PLY',()=>download(scan));save.name='depth-export';
    const scene=button(panel,'Guardar escena para Studio',async()=>{
      scene.disabled=true;
      try{await saveScene(scan,project,null,scan.views||[],project.signal,text=>note.textContent=text);}
      catch(error){note.textContent=error.message;}
      finally{scene.disabled=false;}
    });
    scene.name='depth-scene';
    const remove=button(panel,'Eliminar esta nube',async()=>{
      if(!selected||!window.confirm('¿Eliminar esta nube guardada en este dispositivo?'))return;
      try{
        const id=selected;
        await project.update(p=>{p.depthModels=p.depthModels.filter(m=>m.id!==id);},[],[id]);
        version++;scan=selected=null;redraw();
      }catch(error){note.textContent=error.message;}
    });
    const close=button(panel,'Volver',dismiss);
    node('small','El color por distancia se usa cuando no hay acceso a los píxeles de cámara. Las distancias del sensor son estimaciones. Guarda el PLY por separado del ZIP de fotos.',panel);
    let running=false,xr,layer,overlay,live,gl,closing;
    function endDepth(){
      if(xr)return closing??=xr.end().catch(()=>{closing=null;});
    }
    function redraw(){
      list.replaceChildren();
      for(const m of project.project.depthModels||[]){
        const item=button(list,m.name+' · '+m.count.toLocaleString('es-EC')+' puntos',async()=>{
          const token=++version;
          try{
            const [value]=await project.store.read([m.id]);
            if(token!==version||running)return;
            if(!value)throw Error('No está disponible la nube guardada.');
            scan=value;selected=m.id;
            note.textContent=m.name+' · '+m.frames+(m.frames===1?' lectura integrada · ':' lecturas integradas · ')+(m.colored?'Color de cámara':'Color por distancia');
            redraw();
          }catch(e){note.textContent=e.message;}
        });
        item.disabled=selected===m.id;
      }
      refresh();
      scene.hidden=canvas.hidden=save.hidden=!scan;
      remove.hidden=!selected||project.project.done;
      if(scan)viewer.set(scan);
    }
    function dismiss(){
      if(running&&xr){endDepth();return;}
      project.signal.removeEventListener('abort',abort);
      version++;viewer.dispose();panel.close();panel.remove();
    }
    function abort(){
      endDepth();
      running=false;dismiss();
    }
    async function launch(withColor){
      if(running)return;
      running=true;closing=null;version++;begin.disabled=true;
      note.textContent='Solicitando acceso a los sensores…';
      overlay=node('div',undefined,panel);overlay.className='scan-depth-overlay';overlay.hidden=true;
      overlay.addEventListener('beforexrselect',e=>e.preventDefault());
      const count=node('strong','Buscando profundidad…',overlay);
      const preview=node('canvas',undefined,overlay);
      const guide=node('p','Mantén el móvil estable y avanza de lado.',overlay);
      const done=button(overlay,'Guardar y salir',endDepth);
      done.className='primary';done.name='end-depth';
      const id=unique(),name='Nube '+new Date().toLocaleString('es-EC');
      const map=new DepthMap();
      let saving,stored=0,failed='',reason='',ended=false;
      async function persist(){
        if(saving)await saving;
        if(!map.size||stored===map.frames||project.signal.aborted)return;
        const snapshot=map.snapshot();
        saving=project.update(p=>{
          const rest=(p.depthModels||[]).filter(m=>m.id!==id);
          p.depthModels=[{id,name,count:snapshot.count,frames:snapshot.frames,colored:map.colored},...rest];
        },[[id,snapshot]]).then(()=>{
          project.assets.delete(id);stored=snapshot.frames;failed='';
        },error=>{failed=error.message;}).finally(()=>{saving=null;});
        await saving;
      }
      async function finish(){
        if(ended)return;
        ended=true;
        live?.dispose();gl?.getExtension('WEBGL_lose_context')?.loseContext();
        panel.classList.remove('is-depth-live');
        overlay.remove();xr=layer=live=gl=null;
        close.disabled=true;
        await persist();
        if(project.signal.aborted||!panel.isConnected)return;
        running=false;begin.disabled=close.disabled=false;
        if(map.size){
          scan=map.snapshot();selected=stored===map.frames?id:null;
          note.textContent=(failed?'No se guardó la última versión. Descarga el PLY. ':project.store.temporary?'Temporal. Descarga el PLY. ':'Nube 3D guardada. ')+
            map.size.toLocaleString('es-EC')+' puntos. '+reason;
        }else note.textContent=reason||'Sin profundidad estable. Usa Barrido con la cámara normal.';
        redraw();
      }
      try{
        xr=await navigator.xr.requestSession('immersive-ar',{
          requiredFeatures:['depth-sensing','dom-overlay'],
          optionalFeatures:withColor?['camera-access']:[],
          domOverlay:{root:overlay},
          depthSensing:{usagePreference:['cpu-optimized'],dataFormatPreference:['luminance-alpha','float32'],matchDepthView:true}
        });
        if(project.signal.aborted||!panel.isConnected){endDepth();return;}
        xr.addEventListener('end',finish,{once:true});
        const space=await xr.requestReferenceSpace('local');
        if(ended||closing||project.signal.aborted)return;
        if(xr.depthUsage!=='cpu-optimized')throw Error('depth');
        const element=document.createElement('canvas');
        gl=element.getContext('webgl2',{xrCompatible:true,alpha:true,antialias:false});
        if(!gl)throw Error('webgl');
        layer=new XRWebGLLayer(xr,gl,{alpha:true});
        xr.updateRenderState({baseLayer:layer});
        space.addEventListener('reset',()=>{
          if(!ended){reason='Se reinició el seguimiento. Inicia otra nube para continuar.';endDepth();}
        });
        panel.classList.add('is-depth-live');
        overlay.hidden=false;live=pointView(preview);
        let sample,previous=-Infinity,lastSave=-Infinity,side=144;
        if(withColor&&window.XRWebGLBinding)try{sample=colors(gl,xr);}catch{/* depth-only device */}
        const render=(time,frame)=>{
          if(ended||project.signal.aborted)return;
          xr.requestAnimationFrame(render);
          gl.bindFramebuffer(gl.FRAMEBUFFER,layer.framebuffer);
          gl.clearColor(0,0,0,0);gl.clear(gl.COLOR_BUFFER_BIT);
          if(time-previous<125)return;
          previous=time;
          try{
            const pose=frame.getViewerPose(space),view=pose?.views[0];
            const info=view&&!pose.emulatedPosition&&frame.getDepthInformation(view);
            if(!info){map.pending=null;guide.textContent='Esperando datos del sensor · Busca una zona iluminada.';return;}
            const vp=layer.getViewport(view);
            const start=performance.now();
            const available=Math.max(info.width||0,info.height||0)||144;
            const data=readDepth(info,view.projectionMatrix,view.transform.matrix,vp.width/vp.height,Math.min(side,available));
            let color;
            if(sample)try{color=sample(view,data.width,data.height);}catch{sample=null;}
            const state=map.integrate(data,color);
            if(state.accepted){
              live.set(map);
              count.textContent=map.size.toLocaleString('es-EC')+' puntos · '+(color?'RGB':'Distancia');
              if(!saving&&time-lastSave>4000){lastSave=time;void persist();}
            }
            guide.textContent=failed?'Sin espacio. Termina y descarga la nube.':
              state.checking?'Comprobando la nueva zona…':
              state.lost?'Esperando profundidad estable…':
              state.warming?'Espera una segunda lectura…':
              state.stationary?'Zona estable · Continúa el recorrido.':
              state.added<40?'Zona ya cubierta. Cambia de altura.':'Construyendo · avance lateral suave';
            if(state.accepted)side=depthBudget(side,performance.now()-start);
            if(map.size>=map.limit){reason='Mapa lleno. Continúa con otra nube.';endDepth();}
          }catch{
            reason='El sensor dejó de proporcionar datos compatibles. Puedes usar Barrido.';
            endDepth();
          }
        };
        xr.requestAnimationFrame(render);
      }catch(error){
        if(ended)return;
        reason=error.name==='NotAllowedError'?'Acceso a sensores cancelado.':'No se pudo iniciar la profundidad AR. Usa Barrido desde la cámara normal.';
        await endDepth();
        await finish();
      }
    }
    project.signal.addEventListener('abort',abort,{once:true});
    panel.oncancel=e=>{e.preventDefault();dismiss();};
    panel.onkeydown=e=>e.stopPropagation();
    panel.showModal();redraw();
  }
  return {refresh,lock:value=>{open.disabled=value;}};
}
