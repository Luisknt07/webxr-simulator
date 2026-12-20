import * as THREE from 'three';
import {frameLens} from './PhotoStops.js';

// Render the original scene into a set of sub-frusta, independent of the
// viewport or DPR. Never scale a screenshot, nor resize the live renderer.
const nextFrame=()=>new Promise(resolve=>requestAnimationFrame(resolve));
const projection=`
uniform samplerCube faces;
uniform vec2 tile;
uniform vec2 outputSize;
void main(){
  vec2 uv=(tile+gl_FragCoord.xy)/outputSize;
  float az=(uv.x-.5)*6.28318530718,el=(uv.y-.5)*3.14159265359;
  vec3 ray=vec3(sin(az)*cos(el),sin(el),-cos(az)*cos(el));
  gl_FragColor=textureCube(faces,ray);
}`;

export async function renderPhoto(engine,mode,progress,signal){
  if(engine.closed||engine.exporting||engine.xr)throw Error('Sal de RV para exportar una vista.');
  const raw=engine.points.visible&&engine.tiles.has('file')&&engine.drawn>0;
  if(!raw&&!engine.gaussians?.mesh.visible&&!engine.surface?.group.visible&&!engine.photoStops?.atCamera())
    throw Error('Espera a que se cargue la captura. En COPC necesitas una malla o una foto de referencia para exportar un área completa.');
  const {renderer,scene,uniforms,gaussians}=engine;
  const gl=renderer.getContext(),camera=engine.camera.clone();
  const pano=mode.startsWith('360'),high=mode.endsWith('8k'),small=pano&&mode.endsWith('2k');
  const width=small?2048:(pano?4096:3840)*(high?2:1),height=pano?width/2:width*9/16;
  const side=small?672:high?2688:1344;
  if(pano&&side>renderer.capabilities.maxCubemapSize)throw Error('La GPU no admite este tamaño de panorama. Prueba otra resolución.');
  const canvas=document.createElement('canvas');
  canvas.width=width;canvas.height=height;
  const ctx=canvas.getContext('2d',{alpha:false});
  if(!ctx)throw Error('Memoria insuficiente para la imagen. Prueba con 4K.');
  const tw=pano?1024:1920,th=pano?1024:1080;
  const tile=new THREE.WebGLRenderTarget(tw,th,{minFilter:THREE.LinearFilter,generateMipmaps:false,depthBuffer:!pano});
  const original=renderer.getRenderTarget(),density=uniforms.density.value;
  const control=engine.control.enabled;
  let cube,plane,screen;
  const total=width/tw*height/th+(pano?6:0);
  let done=0;
  const check=()=>{
    if(engine.closed||signal.aborted||engine.xr)throw Error('Exportación cancelada.');
    if(gl.isContextLost())throw Error('Se perdió el contexto gráfico. Vuelve a abrir el recorrido en 4K.');
  };
  const step=async()=>{check();progress(++done,total);await nextFrame();check();};
  async function prepare(view){
    const focal=view.projectionMatrix.elements;
    uniforms.exportFrustum.value.set(1.3/focal[0],1.3/focal[5]);
    if(engine.photoStops?.coversViewport||!gaussians?.mesh.visible)return;
    const start=performance.now();
    async function idle(){
      while(gaussians.busy){
        check();
        if(performance.now()-start>30000||!engine.worker)throw Error('No se pudo ordenar el modelo.');
        await nextFrame();
      }
    }
    await idle();
    gaussians.update(view);
    await idle();
  }
  function render(target,source,view,face){
    renderer.setRenderTarget(target,face);
    if(gl.checkFramebufferStatus(gl.FRAMEBUFFER)!==gl.FRAMEBUFFER_COMPLETE)throw Error('La GPU no pudo reservar memoria. Prueba con 4K.');
    renderer.render(source,view);
  }
  const helpers=engine.outlines.filter(h=>h.visible);
  helpers.forEach(h=>{h.visible=false;});
  engine.exporting=true;engine.control.enabled=false;
  try{
    check();
    await engine.photoStops?.prepare();check();
    if(engine.photoStops?.coversViewport)engine.content.visible=false;
    const pixels=new Uint8Array(tw*th*4),image=ctx.createImageData(tw,th);
    if(pano){
      const rig=new THREE.CubeCamera(camera.near,camera.far,side,{minFilter:THREE.LinearFilter,generateMipmaps:false});
      cube=rig.renderTarget;
      const forward=camera.getWorldDirection(new THREE.Vector3());
      const yaw=new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0,1,0),Math.atan2(-forward.x,-forward.z));
      uniforms.density.value=side*.5;
      // Each side needs its own blend order, including the back of the room.
      for(let i=0;i<6;i++){
        const face=rig.children[i].clone();
        face.position.copy(camera.position);face.quaternion.premultiply(yaw);
        await prepare(face);check();
        render(cube,scene,face,i);
        renderer.setRenderTarget(original);await step();
      }
      screen=new THREE.Scene();
      plane=new THREE.Mesh(new THREE.PlaneBufferGeometry(2,2),new THREE.ShaderMaterial({
        uniforms:{faces:{value:cube.texture},tile:{value:new THREE.Vector2()},outputSize:{value:new THREE.Vector2(width,height)}},
        vertexShader:'void main(){gl_Position=vec4(position.xy,0.,1.);}',fragmentShader:projection,depthTest:false,depthWrite:false
      }));
      plane.frustumCulled=false;screen.add(plane);
    }else{
      camera.aspect=width/height;frameLens(camera,engine.lens);
      uniforms.density.value=height*.5*camera.projectionMatrix.elements[5];
      await prepare(camera);
    }
    for(let y=0;y<height;y+=th)for(let x=0;x<width;x+=tw){
      check();
      if(pano)plane.material.uniforms.tile.value.set(x,height-y-th);
      else camera.setViewOffset(width,height,x,y,tw,th);
      render(tile,pano?screen:scene,camera);
      renderer.readRenderTargetPixels(tile,0,0,tw,th,pixels);
      renderer.setRenderTarget(original);
      // WebGL rows are bottom-up. Composite the premultiplied capture on black.
      const stride=tw*4;
      for(let row=0;row<th;row++)image.data.set(pixels.subarray(row*stride,(row+1)*stride),(th-row-1)*stride);
      for(let i=3;i<image.data.length;i+=4)image.data[i]=255;
      ctx.putImageData(image,x,y);
      await step();
    }
    const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',.98));
    check();
    if(!blob?.size)throw Error('El navegador no pudo codificar la imagen. Prueba en 4K.');
    return new File([blob],'recorrido-'+(pano?'360-':'')+width+'x'+height+'.jpg',{type:blob.type});
  }finally{
    if(!engine.closed)renderer.setRenderTarget(original);
    plane?.geometry.dispose();plane?.material.dispose();tile.dispose();cube?.dispose();
    canvas.width=canvas.height=1;
    uniforms.density.value=density;uniforms.exportFrustum.value.set(0,0);
    gaussians?.axis.set(0,0,0);
    engine.content.visible=true;
    helpers.forEach(h=>{h.visible=true;});
    engine.exporting=false;engine.control.enabled=control;engine.dirty=true;
  }
}
