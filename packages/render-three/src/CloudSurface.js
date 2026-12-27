import {lightingShader} from './ScanEnvironment.js';
import * as THREE from 'three';
import {GLTFLoader} from 'three/examples/jsm/loaders/GLTFLoader.js';
import {DRACOLoader} from 'three/examples/jsm/loaders/DRACOLoader.js';

export const clipping=`
uniform vec3 extent;
uniform vec3 low;
uniform vec3 high;
uniform vec3 cuts[16];
uniform int count;
uniform vec3 boxHalf;
uniform vec3 boxCenter;
uniform vec2 boxAngle;
uniform bool hasObjectMask;
uniform sampler2D objectMask;
uniform mat4 maskSpace;
vec3 relativePosition(vec3 pos){
  return clamp(pos/max(extent,vec3(.0000001))+.5,0.,1.);
}
bool excluded(vec3 p){
  if(boxHalf.x>0.){
    vec3 d=(p-.5)*extent-boxCenter;
    d.xz=mat2(boxAngle.x,boxAngle.y,-boxAngle.y,boxAngle.x)*d.xz;
    if(any(greaterThan(abs(d),boxHalf)))return true;
    if(hasObjectMask){
      vec3 q=(maskSpace*vec4((p-.5)*extent,1.)).xyz;
      if(any(greaterThan(abs(q),vec3(.5))))return true;
      vec3 index=min(vec3(23.),floor((q+.5)*24.));
      vec2 uv=(vec2(index.x,index.y+index.z*24.)+.5)/vec2(24.,576.);
      if(texture2D(objectMask,uv).r<.5)return true;
    }
  }
  if(any(lessThan(p,low))||any(greaterThan(p,high)))return true;
  for(int i=0;i<8;i++){
    if(i>=count)break;
    if(all(greaterThanEqual(p,cuts[2*i]))&&all(lessThanEqual(p,cuts[2*i+1])))return true;
  }
  return false;
}`;

function release(root,keep){
  const disposed=new Set();
  root?.traverse(node=>{
    node.geometry?.dispose();
    for(const mat of [].concat(node.material||[])){
      for(const value of Object.values(mat))if(value?.isTexture&&!disposed.has(value)&&!keep?.has(value)){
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
  const colored=doc.meshes?.length&&doc.meshes.every(m=>m.primitives?.length&&m.primitives.every(p=>{
    const colors=doc.accessors?.[p.attributes?.COLOR_0],positions=doc.accessors?.[p.attributes?.POSITION];
    return colors&&positions&&colors.count===positions.count&&['VEC3','VEC4'].includes(colors.type);
  }));
  if(doc.buffers?.some(b=>b.uri)||doc.images?.some(b=>b.uri)||(!doc.images?.length&&!colored)||
     doc.images?.length>16||doc.skins?.length||doc.animations?.length)
    throw Error('Exporta un GLB estático con color por vértice o texturas integradas.');
  const triangles=doc.meshes?.reduce((n,m)=>n+m.primitives.reduce((k,p)=>k+doc.accessors[p.indices??p.attributes.POSITION].count/3,0),0);
  if(!triangles||triangles>2000000)throw Error('Simplifica la superficie a menos de dos millones de triángulos.');
}

const vertexShader=`
varying vec3 local;
varying vec2 st;
#ifdef USE_COLOR
  varying vec3 baked;
#endif
#ifdef COATED
  varying vec3 surfaceNormal;
  varying vec3 sight;
#endif
varying vec3 site;
varying vec3 eye;
void main(){
  local=position;st=uv;
  #ifdef USE_COLOR
    baked=color;
  #endif
  vec3 world=(modelMatrix*vec4(position,1.)).xyz;
  site=world/length(modelMatrix[0].xyz);
  eye=cameraPosition/length(modelMatrix[0].xyz);
  #ifdef COATED
    surfaceNormal=mat3(modelMatrix)*normal;
    sight=world-cameraPosition;
  #endif
  gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
}`;
const fragmentShader=clipping+lightingShader+`
uniform sampler2D atlas;
uniform vec3 albedo;
uniform mat3 transform;
uniform bool solid;
uniform bool soffit;
#ifdef USE_COLOR
  varying vec3 baked;
#endif
varying vec3 local;
varying vec2 st;
#ifdef COATED
  varying vec3 surfaceNormal;
  varying vec3 sight;
  uniform float rough;
  uniform bool fixture;
  uniform bool glass;
#endif
varying vec3 site;
varying vec3 eye;
void main(){
  if(excluded(relativePosition(local)))discard;
  vec3 c=albedo;
  if(!solid){
    vec4 texel=texture2D(atlas,(transform*vec3(st,1.)).xy);
    if(texel.a<.3)discard;
    c*=texel.rgb;
  }
  #ifdef USE_COLOR
    // glTF vertex colors are linear even on a photographic sRGB material.
    c*=mix(12.92*baked,1.055*pow(baked,vec3(1./2.4))-.055,step(vec3(.0031308),baked));
  #endif
  if(lot&&hasSky&&site.y<base+.016){
    vec2 p=site.xz*meters;
    float edge=max(abs(p.x)-18.05,abs(p.y)-25.45);
    float w=smoothstep(-1.38,-.08,edge)*(1.-smoothstep(.005,.016,site.y-base));
    if(w>.999)discard;
    if(w>0.)c=mix(c,backgroundColor(normalize(site-eye),eye),w);
  }
  if(soffit){
    vec2 pos=site.xz*meters;
    float x=abs(pos.x);
    vec2 radial=vec2(x<2.2?x:mod(x+.713,1.426)-.713,pos.y-21.396);
    float ao=1.-.33*exp(-13.*length(radial));
    c*=ao*(.79+.21*smoothstep(20.95,22.05,pos.y));
  }
  #ifdef COATED
    vec3 incident=normalize(sight),n=normalize(surfaceNormal);
    if(fixture){
      float diffuse=.58+.23*max(0.,dot(n,normalize(vec3(.8,.16,.6))))+.2*max(0.,n.z);
      c*=mix(diffuse,1.09,smoothstep(.73,.95,-n.y));
    }else if(hasSky&&reflectivity>0.){
      vec3 ref=reflect(incident,n);
      // Intersect a finite reflection probe so window reflections shift
      // with translation as well as angle. Both eyes use their own ray.
      vec3 p=site*.48;
      float b=dot(p,ref);
      vec3 direction=normalize(p+ref*(sqrt(max(.001,1.-dot(p,p)+b*b))-b));
      vec3 spec=skyColor(direction,rough*3.);
      float grazing=pow(1.-clamp(abs(dot(incident,n)),0.,1.),5.);
      if(glass){
        float amount=reflectivity*(.46+.54*grazing);
        vec3 coat=spec*vec3(.76,.813,.875);
        if(lot){
          // The camera captured foliage in front of the lower panes. Keep it
          // at the sill while suppressing the duplicate tree line above.
          float clear=smoothstep(.13,1.12,(site.y-base)*meters);
          amount=reflectivity*mix(.28,.95+.05*grazing,clear);
          coat*=.79+.21*smoothstep(.0,.25,-direction.y);
        }
        c=mix(c,coat,amount);
      }else{
        float amount=reflectivity*(.82-.56*rough+.14*grazing);
        float occlusion=mix(.62,1.,smoothstep(-.7,.25,ref.y));
        c=mix(c,mix(spec,vec3(dot(spec,vec3(.22,.71,.07))),.58)*occlusion,amount);
      }
    }
  #endif
  gl_FragColor=vec4(develop(c),1.);
}`;

// A near-native 8K resize can block the main thread for seconds when the
// browser resamples on the CPU. Keep the target dimensions and let the
// browser transfer the canvas backing store directly to the WebGL texture.
async function resizeAtlas(image,factor){
  const width=Math.max(1,Math.round(image.width*factor));
  const height=Math.max(1,Math.round(image.height*factor));
  if(factor>.75&&width*height>4096*4096&&typeof OffscreenCanvas==='function'){
    try{
      const canvas=new OffscreenCanvas(width,height);
      const ctx=canvas.getContext('2d');
      if(ctx&&canvas.transferToImageBitmap&&'imageSmoothingQuality' in ctx){
        ctx.imageSmoothingQuality='high';
        ctx.drawImage(image,0,0,width,height);
        if(!ctx.isContextLost?.())return canvas.transferToImageBitmap();
      }
    }catch(_){/* Fall back on devices with a smaller 2D canvas limit. */}
  }
  return createImageBitmap(image,{resizeWidth:width,resizeHeight:height,resizeQuality:'high'});
}

// The surface is a photographic layer. Point buffers stay authoritative for
// contact, focus, shared positions and the height/monochrome analysis modes.
export class CloudSurface {
  constructor(engine,url){
    this.engine=engine;this.abort=new AbortController();
    // Start the GLB transfer alongside the scan. Its transform still needs the
    // authoritative point-cloud bounds, which can arrive after the download.
    this.download=fetch(url,{signal:this.abort.signal}).then(response=>{
      if(!response.ok)throw Error('No se pudo leer el GLB.');
      return response.arrayBuffer();
    }).then(bytes=>({bytes}),error=>({error}));
  }
  async load(){
    if(!this.download)return;
    const transfer=this.download;
    this.download=null;
    const e=this.engine;
    const draco=new DRACOLoader().setDecoderPath('packages/render-three/vendor/');
    let scene;
    try{
      const {bytes,error}=await transfer;
      if(e.closed)return;
      if(error)throw error;
      readSurface(bytes);
      const loader=new GLTFLoader().setDRACOLoader(draco);
      const gltf=await new Promise((ok,fail)=>loader.parse(bytes,'',ok,fail));
      scene=gltf.scene;
      if(e.closed)return;
      const {center,span}=e.meta;
      const base=new THREE.Matrix4().makeScale(1/span,1/span,1/span)
        .multiply(new THREE.Matrix4().makeTranslation(-center[0],-center[1],-center[2]));
      scene.updateMatrixWorld(true);
      const group=this.group=new THREE.Group(),bounds=new THREE.Box3(),maps=new Set();
      const constrained=e.mobile||navigator.deviceMemory<6;
      const cap=Math.min(e.renderer.capabilities.maxTextureSize,e.settings.detail==='light'?2048:
        constrained?4096:8192);
      scene.traverse(mesh=>{
        if(!mesh.isMesh)return;
        const map=mesh.material?.map;
        if(!mesh.material||map&&!mesh.geometry.attributes.uv)return;
        const geometry=mesh.geometry.clone();
        geometry.applyMatrix(new THREE.Matrix4().multiplyMatrices(base,mesh.matrixWorld));
        geometry.computeBoundingBox();bounds.union(geometry.boundingBox);
        if(map){
          maps.add(map);map.updateMatrix();
          map.anisotropy=Math.min(8,e.renderer.capabilities.getMaxAnisotropy());
        }
        const name=mesh.material.name||'';
        const glass=/glass|vidrio|cristal|vitrage/i.test(name);
        const metal=mesh.material.metalness>.6||/steel|metal|acero|chrome|alumini/i.test(name);
        const lamp=name==='Luminarias de acceso',coated=glass||metal||lamp;
        if(coated&&!geometry.attributes.normal)geometry.computeVertexNormals();
        // Share shader programs across surface finishes. Only coated materials
        // require normals. Uniform branches are constant across a draw call.
        const defines=coated?{COATED:1}:{};
        const albedo=mesh.material.color?.clone().convertLinearToSRGB()||new THREE.Color(1,1,1);
        const uniforms={...e.uniforms,...e.environment.uniforms,atlas:{value:map||null},transform:{value:map?.matrix||new THREE.Matrix3()},
          solid:{value:!map},soffit:{value:name==='Alero'},glass:{value:glass},fixture:{value:lamp},
          albedo:{value:albedo},rough:{value:mesh.material.roughness??(glass ? .035 : .28)}};
        const material=new THREE.ShaderMaterial({uniforms,defines,vertexShader,fragmentShader,side:THREE.DoubleSide,
          vertexColors:geometry.attributes.color?THREE.VertexColors:THREE.NoColors});
        group.add(new THREE.Mesh(geometry,material));
      });
      const size=bounds.getSize(new THREE.Vector3()),centerOffset=bounds.getCenter(new THREE.Vector3());
      if(!group.children.length||centerOffset.length()>.8||size.length()>3||size.length()<.04)
        throw Error('Revisa las coordenadas, texturas, el eje y la escala del GLB.');
      // Bound the combined atlas area as well as the longest side.
      const pixels=Array.from(maps).reduce((sum,t)=>sum+t.image.width*t.image.height,0);
      const atlasScale=Math.min(1,Math.sqrt((e.settings.detail==='light'?8:constrained?16:64)*1048576/Math.max(1,pixels)));
      for(const map of maps){
        const image=map.image,factor=Math.min(1,cap/Math.max(image.width,image.height),atlasScale);
        if(factor<1&&window.createImageBitmap){
          map.image=await resizeAtlas(image,factor);
          if(e.closed)return;
        }
        map.needsUpdate=true;
      }
      if(e.closed)return;
      // The runtime meshes own transformed geometry. Keep only the referenced
      // atlases, releasing the original glTF geometry and unused materials.
      this.maps=maps;
      e.world.add(group);this.ready=true;e.update();
    }catch(error){
      if(!e.closed){
        this.dispose();
        e.events.surfaceError(error.message);
      }
    }finally{
      draco.dispose();
      release(scene,this.maps);
      if(e.closed)this.dispose();
    }
  }
  dispose(){
    this.abort.abort();this.download=null;this.ready=false;
    if(this.group){
      this.engine.world.remove(this.group);
      release(this.group);this.group=null;
    }
    for(const map of this.maps||[]){map.dispose();map.image?.close?.();}
    this.maps=null;
  }
}
