import * as THREE from 'three';
import {GLTFLoader} from 'three/examples/jsm/loaders/GLTFLoader.js';
import {DRACOLoader} from 'three/examples/jsm/loaders/DRACOLoader.js';

export const clipping=`
uniform vec3 extent;
uniform vec3 low;
uniform vec3 high;
uniform vec3 cuts[16];
uniform int count;
vec3 relativePosition(vec3 pos){
  return clamp(pos/max(extent,vec3(.0000001))+.5,0.,1.);
}
bool excluded(vec3 p){
  if(any(lessThan(p,low))||any(greaterThan(p,high)))return true;
  for(int i=0;i<8;i++){
    if(i>=count)break;
    if(all(greaterThanEqual(p,cuts[2*i]))&&all(lessThanEqual(p,cuts[2*i+1])))return true;
  }
  return false;
}`;

function release(root){
  const disposed=new Set();
  root?.traverse(node=>{
    node.geometry?.dispose();
    for(const mat of [].concat(node.material||[])){
      for(const value of Object.values(mat))if(value?.isTexture&&!disposed.has(value)){
        disposed.add(value);value.dispose();value.image?.close?.();
      }
      mat.dispose();
    }
  });
}

function readSurface(bytes){
  const view=new DataView(bytes);
  if(bytes.byteLength<28||view.getUint32(0,true)!==0x46546c67||view.getUint32(4,true)!==2||
     view.getUint32(8,true)!==bytes.byteLength||view.getUint32(16,true)!==0x4e4f534a)
    throw Error('Se necesita un GLB 2.0.');
  const doc=JSON.parse(new TextDecoder().decode(new Uint8Array(bytes,20,view.getUint32(12,true))));
  if(doc.buffers?.some(b=>b.uri)||doc.images?.some(b=>b.uri)||!doc.images?.length||
     doc.images.length>16||doc.skins?.length||doc.animations?.length)
    throw Error('Exporta un GLB estático con texturas integradas.');
  const triangles=doc.meshes?.reduce((n,m)=>n+m.primitives.reduce((k,p)=>k+doc.accessors[p.indices??p.attributes.POSITION].count/3,0),0);
  if(!triangles||triangles>2000000)throw Error('Simplifica la superficie a menos de dos millones de triángulos.');
}

const vertexShader=`
varying vec3 local;
varying vec2 st;
void main(){
  local=position;
  st=uv;
  gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
}`;
const fragmentShader=clipping+`
uniform sampler2D atlas;
uniform mat3 transform;
varying vec3 local;
varying vec2 st;
void main(){
  if(excluded(relativePosition(local)))discard;
  vec4 texel=texture2D(atlas,(transform*vec3(st,1.)).xy);
  if(texel.a<.3) discard;
  gl_FragColor=vec4(texel.rgb,1.);
}`;

// The surface is a photographic layer. Point buffers stay authoritative for
// contact, focus, shared positions and the height/monochrome analysis modes.
export class CloudSurface {
  constructor(engine,url){
    this.engine=engine;this.url=url;this.abort=new AbortController();
  }
  async load(){
    const e=this.engine;
    const draco=new DRACOLoader().setDecoderPath('packages/render-three/vendor/');
    let scene;
    try{
      const response=await fetch(this.url,{signal:this.abort.signal});
      if(!response.ok)throw Error('No se pudo leer el GLB.');
      const bytes=await response.arrayBuffer();readSurface(bytes);
      if(e.closed)return;
      const loader=new GLTFLoader().setDRACOLoader(draco);
      const gltf=await new Promise((ok,fail)=>loader.parse(bytes,'',ok,fail));
      scene=gltf.scene;
      if(e.closed)return;
      const {center,span}=e.meta;
      const base=new THREE.Matrix4().makeScale(1/span,1/span,1/span)
        .multiply(new THREE.Matrix4().makeTranslation(-center[0],-center[1],-center[2]));
      scene.updateMatrixWorld(true);
      const group=this.group=new THREE.Group(),bounds=new THREE.Box3(),maps=new Set();
      const cap=Math.min(e.renderer.capabilities.maxTextureSize,e.settings.detail==='light'?2048:
        e.mobile||navigator.deviceMemory<6?4096:8192);
      scene.traverse(mesh=>{
        if(!mesh.isMesh)return;
        const map=mesh.material?.map;
        if(!map||!mesh.geometry.attributes.uv)return;
        const geometry=mesh.geometry.clone();
        geometry.applyMatrix(new THREE.Matrix4().multiplyMatrices(base,mesh.matrixWorld));
        geometry.computeBoundingBox();bounds.union(geometry.boundingBox);
        maps.add(map);map.updateMatrix();
        map.anisotropy=Math.min(8,e.renderer.capabilities.getMaxAnisotropy());
        const uniforms={...e.uniforms,atlas:{value:map},transform:{value:map.matrix}};
        const material=new THREE.ShaderMaterial({uniforms,vertexShader,fragmentShader,side:THREE.DoubleSide});
        group.add(new THREE.Mesh(geometry,material));
      });
      const size=bounds.getSize(new THREE.Vector3()),centerOffset=bounds.getCenter(new THREE.Vector3());
      if(!group.children.length||centerOffset.length()>.8||size.length()>3||size.length()<.04)
        throw Error('Revisa las coordenadas, texturas, el eje y la escala del GLB.');
      for(const map of maps){
        const image=map.image,factor=Math.min(1,cap/Math.max(image.width,image.height));
        if(factor<1&&window.createImageBitmap){
          map.image=await createImageBitmap(image,{resizeWidth:Math.round(image.width*factor),resizeHeight:Math.round(image.height*factor),resizeQuality:'high'});
        }
        map.needsUpdate=true;
      }
      if(e.closed)return;
      this.source=scene;scene=null;
      e.world.add(group);this.ready=true;e.update();
    }catch(error){
      if(!e.closed){
        this.dispose();
        e.events.surfaceError(error.message);
      }
    }finally{
      draco.dispose();
      release(scene);
      if(e.closed)this.dispose();
    }
  }
  dispose(){
    this.abort.abort();this.ready=false;
    if(this.group){
      this.engine.world.remove(this.group);
      release(this.group);this.group=null;
    }
    release(this.source);this.source=null;
  }
}
