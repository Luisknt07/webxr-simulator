import * as THREE from 'three';
import {normalizeAppearance} from '../shared/avatar-appearance.cjs';

const references={
 'human-f07':{skin:'#d7b19b',hair:'#453026',top:'#49352b',bottom:'#555e68',eyes:'#4d6769'},
 'human-m04':{skin:'#a67e60',hair:'#24201b',top:'#282b25',bottom:'#555239',eyes:'#59402d'},
 'human-f04':{skin:'#ddbda4',hair:'#bfa477',top:'#4d362a',bottom:'#64604a',eyes:'#547379'},
 'human-m06':{skin:'#d2ae94',hair:'#59412f',top:'#b32c2b',bottom:'#35454b',eyes:'#4e6e77'}
};
const masks=new Map(),smooth=(a,b,x)=>{const t=Math.max(0,Math.min(1,(x-a)/(b-a)));return t*t*(3-2*t);};
let hairMask;
function loadMask(id,kind){
 if(kind==='hair'){if(!hairMask){hairMask=new THREE.DataTexture(new Uint8Array([0,255,0]),1,1,THREE.RGBFormat);hairMask.needsUpdate=true;}return Promise.resolve(hairMask);}
 const key=id+':'+kind;if(!masks.has(key))masks.set(key,new Promise((resolve,reject)=>new THREE.TextureLoader().load(new URL('packages/tools/collaboration/assets/humans/'+id+'-'+kind+'-mask.png',document.baseURI).href,texture=>{texture.flipY=false;texture.encoding=THREE.LinearEncoding;resolve(texture);},undefined,reject)).catch(error=>{masks.delete(key);throw error;}));return masks.get(key);
}
const linear=hex=>new THREE.Color(hex).convertSRGBToLinear(),luminance=color=>Math.max(.008,color.r*.2126+color.g*.7152+color.b*.0722);
/** Per-instance uniforms and geometry; original UVs, textures, weights and
 * shared templates never change. Device poses remain authoritative. */
export function createHumanAppearance(model,id,options={}){
 const ref=references[id],materials=[],geometries=[];model.updateMatrixWorld(true);
 model.traverse(mesh=>{
  if(!mesh.isSkinnedMesh)return;let parent=mesh;while(parent&&!parent.userData.avatarPart)parent=parent.parent;const part=parent&&parent.userData.avatarPart;
  const material=mesh.material,kind=/opacity/.test(material.name)?'hair':/head/.test(material.name)?'head':'body',third=kind==='head'?'eyeColor':part==='legs'?'bottomColor':'topColor',thirdRef=kind==='head'?ref.eyes:part==='legs'?ref.bottom:ref.top;
  const uniforms={stAvatarMask:{value:null},stAvatarSkin:{value:linear(ref.skin)},stAvatarHair:{value:linear(ref.hair)},stAvatarThird:{value:linear(thirdRef)},stAvatarAmount:{value:new THREE.Vector3()},stAvatarReference:{value:new THREE.Vector3(luminance(linear(ref.skin)),luminance(linear(ref.hair)),luminance(linear(thirdRef)))},stAvatarEyes:{value:kind==='head'?1:0},stAvatarPattern:{value:0},stAvatarTop:{value:kind==='body'&&third==='topColor'?1:0},stAvatarFootwear:{value:part==='legs'&&id.startsWith('human-m')?1:0}};
  material.onBeforeCompile=shader=>{
   Object.assign(shader.uniforms,uniforms);shader.vertexShader=shader.vertexShader.replace('#include <common>','#include <common>\nvarying vec3 stAvatarRest;').replace('#include <begin_vertex>','#include <begin_vertex>\nstAvatarRest=position;');
   shader.fragmentShader=shader.fragmentShader.replace('#include <common>','#include <common>\nuniform sampler2D stAvatarMask;\nuniform vec3 stAvatarSkin,stAvatarHair,stAvatarThird,stAvatarAmount,stAvatarReference;\nuniform float stAvatarEyes,stAvatarPattern,stAvatarTop,stAvatarFootwear;\nvarying vec3 stAvatarRest;');
   shader.fragmentShader=shader.fragmentShader.replace('#include <map_fragment>','#include <map_fragment>\nvec3 stWeights = texture2D(stAvatarMask, vUv).rgb;\nstWeights /= max(1.0, stWeights.r + stWeights.g + stWeights.b);\nif(stAvatarFootwear>0.5)stWeights.b*=smoothstep(-1.58,-1.54,stAvatarRest.y);\nfloat stGarment=stWeights.b*stAvatarTop;\nfloat stLum = dot(diffuseColor.rgb, vec3(0.2126,0.7152,0.0722));\nif (stAvatarEyes > 0.5) stWeights.b *= smoothstep(0.015,0.07,max(diffuseColor.r,max(diffuseColor.g,diffuseColor.b))-min(diffuseColor.r,min(diffuseColor.g,diffuseColor.b)))*(1.0-smoothstep(0.18,0.42,stLum))*smoothstep(0.006,0.025,stLum);\nstWeights.r *= smoothstep(0.005,0.055,diffuseColor.r-diffuseColor.b);\nstWeights *= stAvatarAmount;\nvec3 stShade = clamp(vec3(stLum)/stAvatarReference,vec3(0.06),vec3(2.5));\nstShade.g=min(stShade.g,1.45); if(stAvatarEyes>0.5)stShade.b=min(stShade.b,1.1);\ndiffuseColor.rgb = diffuseColor.rgb * (1.0-clamp(stWeights.r+stWeights.g+stWeights.b,0.0,1.0)) + stWeights.r*stAvatarSkin*stShade.r + stWeights.g*stAvatarHair*stShade.g + stWeights.b*stAvatarThird*stShade.b;\nif(stAvatarPattern>0.5&&stGarment>0.01){float stBand=stAvatarPattern<1.5?1.0-smoothstep(0.013,0.022,min(abs(stAvatarRest.y+0.43),abs(stAvatarRest.y+0.58))):smoothstep(0.42,0.58,fract(stAvatarRest.y*22.0));diffuseColor.rgb=mix(diffuseColor.rgb,stAvatarPattern<1.5?vec3(0.68,0.73,0.62):diffuseColor.rgb*0.38,stBand*stGarment*0.85);}');
  };material.needsUpdate=true;material.userData.avatarAppearance=uniforms;materials.push({uniforms,kind,third});
  if(part==='head'){
   const geometry=mesh.geometry.clone();mesh.geometry=geometry;const base=geometry.attributes.position.array.slice(),eyes=[];
   const joints=geometry.attributes.skinIndex,weights=geometry.attributes.skinWeight;for(let i=0;i<geometry.attributes.position.count;i++){let weight=0;for(let k=0;k<4;k++){const bone=mesh.skeleton.bones[joints.array[i*4+k]];if(bone&&/(?:L|R)Eye$/.test(bone.userData.name||bone.name))weight+=weights.array[i*4+k];}eyes.push(weight>.55);}
   geometries.push({geometry,base,eyes,kind});
  }
 });
 let accessories=null,disposed=false;
 function ensureAccessories(){if(accessories||!options.anchor)return;accessories=new THREE.Group();options.anchor.add(accessories);const glasses=new THREE.Group(),helmet=new THREE.Group();accessories.add(glasses,helmet);accessories.glasses=glasses;accessories.helmet=helmet;const frame=new THREE.MeshStandardMaterial({color:'#292f38',roughness:.55}),hat=new THREE.MeshStandardMaterial({color:'#e5ba35',roughness:.65}),add=(group,geometry,material,x,y,z)=>{const m=new THREE.Mesh(geometry,material);m.position.set(x,y,z);m.raycast=()=>{};group.add(m);return m;};frame.color.convertSRGBToLinear();hat.color.convertSRGBToLinear();for(const sign of [-1,1]){const ring=add(glasses,new THREE.TorusBufferGeometry(.024,.0023,5,16),frame,sign*.032,-.005,-.067);ring.scale.y=.65;add(glasses,new THREE.BoxBufferGeometry(.004,.004,.085),frame,sign*.059,-.005,-.025);}add(glasses,new THREE.BoxBufferGeometry(.021,.003,.003),frame,0,0,-.067);const cap=add(helmet,new THREE.SphereBufferGeometry(1,16,8,0,Math.PI*2,0,Math.PI/2),hat,0,.105,.025);cap.scale.set(.112,.072,.135);add(helmet,new THREE.CylinderBufferGeometry(.125,.125,.007,20),hat,0,.105,.012);}

 const ready=Promise.all(materials.map(async entry=>{entry.uniforms.stAvatarMask.value=await(options.loadMask||loadMask)(id,entry.kind);}));
 function apply(input){
  if(disposed)return;const config=normalizeAppearance(input),color=(key,fallback)=>linear(config[key]==='original'?fallback:config[key]);
  if(config.eyewear!=='none'||config.headwear!=='none')ensureAccessories();if(accessories){accessories.glasses.visible=config.eyewear==='glasses';accessories.helmet.visible=config.headwear==='helmet';}
  for(const {uniforms,third}of materials){uniforms.stAvatarSkin.value.copy(color('skinTone',ref.skin));uniforms.stAvatarHair.value.copy(color('hairColor',ref.hair));uniforms.stAvatarThird.value.copy(color(third,third==='eyeColor'?ref.eyes:third==='bottomColor'?ref.bottom:ref.top));uniforms.stAvatarAmount.value.set(config.skinTone==='original'?0:1,config.hairColor==='original'?0:1,config[third]==='original'?0:1);uniforms.stAvatarPattern.value=config.outfitStyle==='original'?0:config.outfitStyle==='workwear'?1:2;}
  const point=new THREE.Vector3();
  for(const item of geometries){const {geometry,base,eyes,kind}=item,array=geometry.attributes.position.array;
   for(let i=0;i<array.length;i+=3){point.fromArray(base,i);const neck=smooth(-.14,-.065,point.y),jaw=Math.exp(-Math.pow((point.y+.073)/.045,2))*neck;point.x*=1+config.face.width*.12*neck+config.face.jaw*.14*jaw;
    point.x*=1+config.face.cheeks*.08*Math.exp(-Math.pow((point.y+.035)/.04,2));point.x*=1+config.face.ears*.18*smooth(.06,.085,Math.abs(point.x));point.y*=1+config.face.height*.08*neck;point.y-=config.face.chin*.009*Math.exp(-Math.pow((point.y+.11)/.025,2));
    if(!eyes[i/3])point.z-=config.face.nose*.008*Math.exp(-Math.pow(point.x/.025,2)-Math.pow((point.y+.03)/.028,2)-Math.pow((point.z+.042)/.045,2));
    if(kind==='hair'&&config.hairStyle!=='original'){const influence=smooth(.018,.065,point.y)*.7+smooth(.07,.13,point.z)*smooth(-.065,.015,point.y)*.3,factor=(config.hairStyle==='compact'?-.20:.18)*Math.min(1,influence);point.x*=1+factor;point.y=.025+(point.y-.025)*(1+factor);point.z=.055+(point.z-.055)*(1+factor);}
    point.toArray(array,i);
   }
   geometry.attributes.position.needsUpdate=true;geometry.computeVertexNormals();geometry.computeBoundingSphere();
  }
  return config;
 }
 return{ready,apply,dispose(){if(disposed)return;disposed=true;for(const {geometry}of geometries)geometry.dispose();if(accessories){const mats=new Set();accessories.traverse(o=>{if(o.geometry)o.geometry.dispose();if(o.material)mats.add(o.material);});mats.forEach(m=>m.dispose());accessories.parent.remove(accessories);}}};
}
