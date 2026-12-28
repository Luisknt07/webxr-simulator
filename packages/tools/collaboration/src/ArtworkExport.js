import * as THREE from 'three';
import {GLTFExporter} from 'three/examples/jsm/exporters/GLTFExporter.js';
import {surfacePatch} from './SurfaceInk.js';

export function exportPainting(workshop,{board,strokes}){
  const [x,y]=board.size,scale=4096/Math.max(x,y);
  const canvas=workshop.dom.createElement('canvas');
  canvas.width=Math.round(x*scale);canvas.height=Math.round(y*scale);
  workshop.view.paintBoard(board,canvas.getContext('2d'),strokes,canvas.width,canvas.height);
  return new Promise((resolve,reject)=>canvas.toBlob(blob=>{
    if(blob)resolve(blob);else reject(Error('No se pudo crear el PNG.'));
  },'image/png'));
}

// The gallery uses compressed GPU textures. Render the original base colour
// and the real clipped brush footprints in UV space, without scene lighting.
// WebGL row zero maps directly to glTF v=0, the top row of the embedded PNG.
function bake(workshop,mesh,strokes){
  const renderer=workshop.ctx.renderer,source=mesh.material;
  if(!mesh.geometry.attributes.uv || Array.isArray(source))throw Error('Se necesita una malla con mapa UV y un solo material.');
  const texture=source.map,image=texture?.image;
  const gl=renderer.getContext();
  if(gl.isContextLost())throw Error('Se perdió el contexto gráfico. Vuelve a abrir la copia para exportarla.');
  const side=Math.min(4096,renderer.capabilities.maxTextureSize,gl.getParameter(gl.MAX_RENDERBUFFER_SIZE));
  const width=Math.min(side,image?.width||2048),height=Math.min(side,image?.height||2048);
  const target=new THREE.WebGLRenderTarget(width,height,{
    encoding:THREE.sRGBEncoding,depthBuffer:false,stencilBuffer:false,
    minFilter:THREE.LinearFilter,generateMipmaps:false
  });
  const stage=new THREE.Scene(),camera=new THREE.OrthographicCamera(-1,1,1,-1,0,2);
  camera.position.z=1;
  const base=new THREE.Mesh(new THREE.PlaneBufferGeometry(2,2),new THREE.MeshBasicMaterial({
    map:texture||null,color:source.color||0xffffff,toneMapped:false,depthTest:false,depthWrite:false
  }));
  const previous=renderer.getRenderTarget(),auto=renderer.autoClear,xr=renderer.xr.enabled;
  try{
    renderer.xr.enabled=false;renderer.autoClear=false;renderer.setRenderTarget(target);
    renderer.clear();stage.add(base);renderer.render(stage,camera);stage.remove(base);
    mesh.updateWorldMatrix(true,false);
    for(const stroke of strokes){
      const layer=surfacePatch(mesh,stroke,true);
      if(!layer)throw Error('Un trazo no coincide con esta versión del modelo.');
      try{
        stage.add(layer);renderer.render(stage,camera);
      }finally{
        stage.remove(layer);
        layer.traverse(o=>{if(o.isMesh){o.material.dispose();o.geometry.dispose();}});
      }
    }
    const canvas=workshop.dom.createElement('canvas');canvas.width=width;canvas.height=height;
    const context=canvas.getContext('2d'),pixels=context.createImageData(width,height);
    renderer.readRenderTargetPixels(target,0,0,width,height,new Uint8Array(pixels.data.buffer));
    context.putImageData(pixels,0,0);
    return canvas;
  }finally{
    renderer.setRenderTarget(previous);renderer.autoClear=auto;renderer.xr.enabled=xr;
    base.material.dispose();base.geometry.dispose();target.dispose();
  }
}

export async function exportSculpture(workshop,{target,title,strokes}){
  const mesh=workshop.view.ink.targets.get(target);
  if(!mesh||!workshop.view.ink.visible(mesh))throw Error('Vuelve a la sala de la escultura.');
  const map=new THREE.CanvasTexture(bake(workshop,mesh,strokes));
  map.flipY=false;map.encoding=THREE.sRGBEncoding;
  // Export only the selected mesh. Never reparent the original or serialize
  // helper objects, controllers, other exhibits or private room state.
  const source=mesh.material;
  const material=new THREE.MeshStandardMaterial({map,roughness:source.roughness??.75,metalness:source.metalness??0,side:source.side});
  const geometry=mesh.geometry.clone();
  try{
    const copy=new THREE.Mesh(geometry,material);
    copy.name=title;
    mesh.matrixWorld.decompose(copy.position,copy.quaternion,copy.scale);
    copy.position.set(0,0,0);
    copy.updateMatrixWorld(true);
    const buffer=await new Promise(resolve=>new GLTFExporter().parse(copy,resolve,{binary:true,embedImages:true}));
    if(!(buffer instanceof ArrayBuffer))throw Error('No se pudo generar el GLB.');
    return new Blob([buffer],{type:'model/gltf-binary'});
  }finally{
    geometry.dispose();map.dispose();material.dispose();
  }
}
