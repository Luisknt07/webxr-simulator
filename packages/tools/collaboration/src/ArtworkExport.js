import * as THREE from 'three';
import {GLTFExporter} from 'three/examples/jsm/exporters/GLTFExporter.js';
import {surfacePatch} from './SurfaceInk.js';

export function exportPainting(workshop,{board,strokes},resolution=4096){
  if(![2048,4096,8192].includes(resolution))throw Error('Elige 2048, 4096 u 8192 px.');
  const [x,y]=board.size,scale=resolution/Math.max(x,y);
  const canvas=workshop.dom.createElement('canvas');
  canvas.width=Math.round(x*scale);canvas.height=Math.round(y*scale);
  try{
    const ctx=canvas.getContext('2d',{willReadFrequently:true});
    if(!ctx||ctx.isContextLost?.())throw Error('Falta memoria. Elige una resolución menor.');
    workshop.view.paintBoard(board,ctx,strokes,canvas.width,canvas.height);
    if(ctx.isContextLost?.())throw Error('Se agotó la memoria de imagen. Reduce la resolución.');
  }
  finally{workshop.view.releasePaper();}
  return new Promise((resolve,reject)=>canvas.toBlob(blob=>{
    if(blob)resolve(blob);else reject(Error('No se pudo crear el PNG.'));
  },'image/png'));
}

// The gallery uses compressed GPU textures. Render the original base colour
// and the real clipped brush footprints in UV space, without scene lighting.
// WebGL row zero maps directly to glTF v=0, the top row of the embedded PNG.
function bake(workshop,mesh,strokes,channel){
  const renderer=workshop.ctx.renderer,source=mesh.material;
  if(!mesh.geometry.attributes.uv || Array.isArray(source))throw Error('Se necesita una malla con mapa UV y un solo material.');
  const finish=channel==='finish',rgb=channel==='map',normals=channel==='normalMap'&&strokes.length>0;
  const texture=source[channel],image=(finish?source.map||source.roughnessMap||source.metalnessMap:texture||(normals&&source.map))?.image;
  const gl=renderer.getContext();
  if(gl.isContextLost())throw Error('Se perdió el contexto gráfico. Vuelve a abrir la copia para exportarla.');
  const side=Math.min(4096,renderer.capabilities.maxTextureSize,gl.getParameter(gl.MAX_RENDERBUFFER_SIZE));
  const width=Math.min(side,image?.width||2048),height=Math.min(side,image?.height||2048);
  const target=new THREE.WebGLRenderTarget(width,height,{
    encoding:rgb?THREE.sRGBEncoding:THREE.LinearEncoding,depthBuffer:false,stencilBuffer:false,
    minFilter:THREE.LinearFilter,generateMipmaps:false
  });
  const stage=new THREE.Scene(),camera=new THREE.OrthographicCamera(-1,1,1,-1,0,2);
  camera.position.z=1;
  const base=new THREE.Mesh(new THREE.PlaneBufferGeometry(2,2),new THREE.MeshBasicMaterial({
    map:texture||null,color:rgb&&source.color||0xffffff,toneMapped:false,depthTest:false,depthWrite:false
  }));
  if(normals){
    // Bake the source normal strength once. A mesh with no authored normal
    // texture starts flat everywhere outside the footprint of the paint.
    base.material.dispose();
    base.material=new THREE.ShaderMaterial({
      depthTest:false,depthWrite:false,toneMapped:false,
      uniforms:{original:{value:texture||null},scale:{value:source.normalScale||new THREE.Vector2(1,1)}},
      vertexShader:'varying vec2 coord;void main(){coord=uv;gl_Position=vec4(position.xy,0.,1.);}',
      fragmentShader:`uniform sampler2D original;uniform vec2 scale;varying vec2 coord;
        void main(){
          vec3 n=${texture?'texture2D(original,coord).xyz*2.-1.':'vec3(0.,0.,1.)'};
          n.xy*=scale;
          gl_FragColor=vec4(normalize(n)*.5+.5,1.);
        }`
    });
  }else if(finish){
    const r=source.roughnessMap,m=source.metalnessMap;
    base.material.dispose();
    base.material=new THREE.ShaderMaterial({
      depthTest:false,depthWrite:false,toneMapped:false,
      uniforms:{r:{value:r||null},m:{value:m||null},factors:{value:new THREE.Vector2(source.roughness??.75,source.metalness??0)}},
      vertexShader:'varying vec2 coord;void main(){coord=uv;gl_Position=vec4(position.xy,0.,1.);}',
      fragmentShader:`uniform sampler2D r,m;uniform vec2 factors;varying vec2 coord;
        void main(){gl_FragColor=vec4(1.,factors*vec2(${r?'texture2D(r,coord).g':'1.'},${m?'texture2D(m,coord).b':'1.'}),1.);}`
    });
  }
  const previous=renderer.getRenderTarget(),auto=renderer.autoClear,xr=renderer.xr.enabled;
  try{
    renderer.xr.enabled=false;renderer.autoClear=false;renderer.setRenderTarget(target);
    renderer.clear();stage.add(base);renderer.render(stage,camera);stage.remove(base);
    mesh.updateWorldMatrix(true,false);
    const room=workshop.studio.room;
    const rubs=strokes.map((s,i)=>({s,i})).filter(({s})=>s.brush==='eraser');
    for(const [i,stroke] of strokes.entries()){
      if(stroke.sculpt||stroke.brush==='eraser'||(finish||normals)&&!stroke.finish)continue;
      const masks=rubs.filter(({s,i:j})=>j>i&&(s.inkAuthor?s.inkAuthor===stroke.inkAuthor:!room||s.ownerId===room.hostId||s.ownerId===stroke.ownerId)).map(({s})=>s);
      const layer=surfacePatch(mesh,stroke,finish||normals?channel:true,masks);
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
  // Match the stacked live renderer. Isolation is a local inspection aid.
  strokes=strokes.slice().sort((a,b)=>(a.paintLayer||1)-(b.paintLayer||1));
  const textures=[];
  const relief=strokes.some(s=>s.coating?.relief>0);
  const output=channel=>{
    const painted=channel==='map'||channel==='finish'||channel==='normalMap'&&relief;
    const map=new THREE.CanvasTexture(bake(workshop,mesh,painted?strokes:[],channel));
    map.flipY=false;map.encoding=channel==='map'?THREE.sRGBEncoding:THREE.LinearEncoding;
    textures.push(map);
    return map;
  };
  // Export only the selected mesh. Never reparent the original or serialize
  // helper objects, controllers, other exhibits or private room state.
  const source=mesh.material;
  const material=new THREE.MeshStandardMaterial({roughness:source.roughness??.75,metalness:source.metalness??0,side:source.side});
  const geometry=mesh.geometry.clone();
  try{
    material.map=output('map');
    if(strokes.some(s=>s.finish)||source.roughnessMap||source.metalnessMap){
      material.roughnessMap=material.metalnessMap=output('finish');
      material.roughness=material.metalness=1;
    }
    if(source.normalMap||relief){
      material.normalMap=output('normalMap');
      if(!relief)material.normalScale.copy(source.normalScale);
    }
    if(source.aoMap){
      material.aoMap=output('aoMap');material.aoMapIntensity=source.aoMapIntensity??1;
      if(!geometry.attributes.uv2)geometry.setAttribute('uv2',geometry.attributes.uv);
    }
    const copy=new THREE.Mesh(geometry,material);
    copy.name=title;
    mesh.matrixWorld.decompose(copy.position,copy.quaternion,copy.scale);
    copy.position.set(0,0,0);
    copy.updateMatrixWorld(true);
    const buffer=await new Promise(resolve=>new GLTFExporter().parse(copy,resolve,{binary:true,embedImages:true}));
    if(!(buffer instanceof ArrayBuffer))throw Error('No se pudo generar el GLB.');
    return new Blob([buffer],{type:'model/gltf-binary'});
  }finally{
    geometry.dispose();for(const texture of textures)texture.dispose();material.dispose();
  }
}
