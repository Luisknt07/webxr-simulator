import * as THREE from 'three';
import {normalizeAppearance,OUTFITS} from '../shared/avatar-appearance.cjs';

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
const WORK_CLOTH=`
if(stAvatarPattern>2.5 && stAvatarTorso>0.5){
  float y=stAvatarRest.y, x=abs(stAvatarRest.x);
  float torso=stGarment * smoothstep(-0.80,-0.77,y) * (1.0-smoothstep(-0.18,-0.16,y));
  float front=1.0-smoothstep(-0.012,0.025,stAvatarRest.z);
  float zipper=(1.0-smoothstep(0.004,0.008,x))*front;
  if(stAvatarPattern<4.5){
    float neckline=mix(0.0,mix(0.029,0.114,smoothstep(-0.44,-0.21,y)),front);
    float edge=mix(0.155,0.200,smoothstep(-0.74,-0.29,y));
    float vest=torso*smoothstep(neckline,neckline+0.014,x)*(1.0-smoothstep(edge,edge+0.02,x));
    float band=1.0-smoothstep(0.014,0.021,min(abs(y+0.515),abs(y+0.659)));
    float shoulder=(1.0-smoothstep(0.009,0.016,abs(x-0.116)))*smoothstep(-0.53,-0.49,y);
    vec3 fabric=stAvatarPattern<3.5?vec3(0.62,0.79,0.026):vec3(0.98,0.24,0.024);
    vec3 cloth=mix(fabric*mix(0.64,1.0,clamp(stLum*2.0,0.0,1.0)),vec3(0.67,0.72,0.70),max(band,shoulder)*0.87);
    float seam=max(zipper,1.0-smoothstep(0.006,0.014,abs(edge-x)));
    diffuseColor.rgb=mix(diffuseColor.rgb,mix(cloth,cloth*0.45,seam),vest);
  } else {
    float pocket=(1.0-smoothstep(0.008,0.017,abs(y+0.407)))*smoothstep(0.050,0.063,x)*(1.0-smoothstep(0.129,0.142,x))*front;
    vec3 cloth=stAvatarPattern<5.5?diffuseColor.rgb:vec3(0.78,0.83,0.85)*mix(0.74,1.0,clamp(stLum,0.0,1.0));
    diffuseColor.rgb=mix(diffuseColor.rgb,cloth*(1.0-0.55*max(pocket,zipper)),torso);
  }
}
`;

function headEquipment(model,anchor) {
 const group=new THREE.Group();group.name='Accesorios del operario';anchor.add(group);
 let skullTop=.091,eyeHalf=.031,eyeY=0,eyeZ=-.059;
 const eyes=[];
 model.traverse(object=>{
  if(object.isBone&&/(?:L|R)Eye$/.test(object.userData.name||object.name))eyes.push(model.worldToLocal(object.getWorldPosition(new THREE.Vector3())));
  if(object.isSkinnedMesh&&/head/.test(object.material.name)){
   object.geometry.computeBoundingBox();
   skullTop=Math.max(.072,Math.min(.119,object.geometry.boundingBox.max.y));
  }
 });
 if(eyes.length===2){
  eyeHalf=Math.max(.026,Math.min(.039,Math.abs(eyes[0].x-eyes[1].x)*.5));
  eyeY=(eyes[0].y+eyes[1].y)*.5;
  eyeZ=(eyes[0].z+eyes[1].z)*.5-.010;
 }
 const frames=new THREE.Group(),hat=new THREE.Group();frames.name='Gafas ajustadas a los ojos';hat.name='Protección de cabeza';group.add(frames,hat);
 const frame=new THREE.MeshStandardMaterial({color:linear('#26303b'),roughness:.49});
 const lens=new THREE.MeshStandardMaterial({color:linear('#c1e6ef'),roughness:.15,transparent:true,opacity:.19,depthWrite:false,side:THREE.DoubleSide});
 const shell=new THREE.MeshStandardMaterial({color:linear('#e5ba35'),roughness:.55});
 const materialList=[frame,lens,shell];
 const add=(parent,geometry,material,x,y,z)=>{const mesh=new THREE.Mesh(geometry,material);mesh.position.set(x,y,z);mesh.raycast=()=>{};parent.add(mesh);return mesh;};
 const radius=eyeHalf*.79,lenses=[];
 for(const side of [-1,1]){
  const rim=add(frames,new THREE.TorusBufferGeometry(radius,.0022,5,18),frame,side*eyeHalf,eyeY,eyeZ);rim.scale.y=.68;
  const glass=add(frames,new THREE.CircleBufferGeometry(radius-.001,18),lens,side*eyeHalf,eyeY,eyeZ+.001);glass.scale.y=.68;lenses.push(glass);
  const start=new THREE.Vector3(side*(eyeHalf+radius),eyeY,eyeZ),end=new THREE.Vector3(side*.082,eyeY-.012,.043),delta=end.clone().sub(start);
  const temple=add(frames,new THREE.CylinderBufferGeometry(.002,.002,delta.length(),6),frame,0,0,0);
  temple.position.copy(start).addScaledVector(delta,.5);temple.quaternion.setFromUnitVectors(new THREE.Vector3(0,1,0),delta.normalize());
 }
 add(frames,new THREE.BoxBufferGeometry(Math.max(.011,(eyeHalf-radius)*2+.003),.004,.005),frame,0,eyeY+.004,eyeZ);
 const crown=add(hat,new THREE.SphereBufferGeometry(1,20,9,0,Math.PI*2,0,Math.PI/2),shell,0,skullTop-.034,.017);
 crown.scale.set(.107,.080,.119);
 const brim=add(hat,new THREE.CylinderBufferGeometry(1,1,.006,28),shell,0,skullTop-.034,-.002);brim.scale.set(.111,1,.134);
 const capVisor=add(hat,new THREE.CylinderBufferGeometry(1,1,.005,20),shell,0,skullTop-.042,-.084);capVisor.scale.set(.093,1,.065);
 return {group,skullTop,apply(config){
  frames.visible=config.eyewear!=='none';lenses.forEach(mesh=>{mesh.visible=config.eyewear==='safety';});
  const cap=config.headwear==='cap';hat.visible=config.headwear!=='none';capVisor.visible=cap;brim.visible=!cap;
  crown.scale.set(.107,cap?.055:.080,.119);
  shell.color.copy(linear(cap?'#263c56':config.headwear==='helmet-white'?'#f2f4ed':'#e5ba35'));
 },dispose(){group.traverse(object=>{if(object.geometry)object.geometry.dispose();});materialList.forEach(material=>material.dispose());group.removeFromParent?group.removeFromParent():anchor.remove(group);}};
}
/** Per-instance uniforms and geometry; original UVs, textures, weights and
 * shared templates never change. Device poses remain authoritative. */
export function createHumanAppearance(model,id,options={}){
 const ref=references[id],materials=[],geometries=[];model.updateMatrixWorld(true);
 model.traverse(mesh=>{
  if(!mesh.isSkinnedMesh)return;let parent=mesh;while(parent&&!parent.userData.avatarPart)parent=parent.parent;const part=parent&&parent.userData.avatarPart;
  const material=mesh.material,kind=/opacity/.test(material.name)?'hair':/head/.test(material.name)?'head':'body',third=kind==='head'?'eyeColor':part==='legs'?'bottomColor':'topColor',thirdRef=kind==='head'?ref.eyes:part==='legs'?ref.bottom:ref.top;
  const uniforms={stAvatarMask:{value:null},stAvatarSkin:{value:linear(ref.skin)},stAvatarHair:{value:linear(ref.hair)},stAvatarThird:{value:linear(thirdRef)},stAvatarAmount:{value:new THREE.Vector3()},stAvatarReference:{value:new THREE.Vector3(luminance(linear(ref.skin)),luminance(linear(ref.hair)),luminance(linear(thirdRef)))},stAvatarEyes:{value:kind==='head'?1:0},stAvatarPattern:{value:0},stAvatarTop:{value:kind==='body'&&third==='topColor'?1:0},stAvatarTorso:{value:kind==='body'&&part==='torso'?1:0},stAvatarFootwear:{value:part==='legs'&&id.startsWith('human-m')?1:0}};
  material.onBeforeCompile=shader=>{
   Object.assign(shader.uniforms,uniforms);shader.vertexShader=shader.vertexShader.replace('#include <common>','#include <common>\nvarying vec3 stAvatarRest;').replace('#include <begin_vertex>','#include <begin_vertex>\nstAvatarRest=position;');
   shader.fragmentShader=shader.fragmentShader.replace('#include <common>','#include <common>\nuniform sampler2D stAvatarMask;\nuniform vec3 stAvatarSkin,stAvatarHair,stAvatarThird,stAvatarAmount,stAvatarReference;\nuniform float stAvatarEyes,stAvatarPattern,stAvatarTop,stAvatarTorso,stAvatarFootwear;\nvarying vec3 stAvatarRest;');
   shader.fragmentShader=shader.fragmentShader.replace('#include <map_fragment>','#include <map_fragment>\nvec3 stWeights = texture2D(stAvatarMask, vUv).rgb;\nstWeights /= max(1.0, stWeights.r + stWeights.g + stWeights.b);\nif(stAvatarFootwear>0.5)stWeights.b*=smoothstep(-1.58,-1.54,stAvatarRest.y);\nfloat stGarment=stWeights.b*stAvatarTop;\nfloat stLum = dot(diffuseColor.rgb, vec3(0.2126,0.7152,0.0722));\nif (stAvatarEyes > 0.5) stWeights.b *= smoothstep(0.015,0.07,max(diffuseColor.r,max(diffuseColor.g,diffuseColor.b))-min(diffuseColor.r,min(diffuseColor.g,diffuseColor.b)))*(1.0-smoothstep(0.18,0.42,stLum))*smoothstep(0.006,0.025,stLum);\nstWeights.r *= smoothstep(0.005,0.055,diffuseColor.r-diffuseColor.b);\nstWeights *= stAvatarAmount;\nvec3 stShade = clamp(vec3(stLum)/stAvatarReference,vec3(0.06),vec3(2.5));\nstShade.g=min(stShade.g,1.45); if(stAvatarEyes>0.5)stShade.b=min(stShade.b,1.1);\ndiffuseColor.rgb = diffuseColor.rgb * (1.0-clamp(stWeights.r+stWeights.g+stWeights.b,0.0,1.0)) + stWeights.r*stAvatarSkin*stShade.r + stWeights.g*stAvatarHair*stShade.g + stWeights.b*stAvatarThird*stShade.b;\nif(stAvatarPattern>0.5&&stAvatarPattern<2.5&&stGarment>0.01){float stBand=stAvatarPattern<1.5?1.0-smoothstep(0.013,0.022,min(abs(stAvatarRest.y+0.43),abs(stAvatarRest.y+0.58))):smoothstep(0.42,0.58,fract(stAvatarRest.y*22.0));diffuseColor.rgb=mix(diffuseColor.rgb,stAvatarPattern<1.5?vec3(0.68,0.73,0.62):diffuseColor.rgb*0.38,stBand*stGarment*0.85);}' + WORK_CLOTH);
  };material.needsUpdate=true;material.userData.avatarAppearance=uniforms;materials.push({uniforms,kind,third});
  if(part==='head'){
   const geometry=mesh.geometry.clone();mesh.geometry=geometry;const base=geometry.attributes.position.array.slice(),eyes=[];
   const joints=geometry.attributes.skinIndex,weights=geometry.attributes.skinWeight;for(let i=0;i<geometry.attributes.position.count;i++){let weight=0;for(let k=0;k<4;k++){const bone=mesh.skeleton.bones[joints.array[i*4+k]];if(bone&&/(?:L|R)Eye$/.test(bone.userData.name||bone.name))weight+=weights.array[i*4+k];}eyes.push(weight>.55);}
   geometries.push({geometry,base,eyes,kind});
  }
 });
 let accessories=null,disposed=false;
 const ready=Promise.all(materials.map(async entry=>{entry.uniforms.stAvatarMask.value=await(options.loadMask||loadMask)(id,entry.kind);}));
 function apply(input){
  if(disposed)return;const config=normalizeAppearance(input),color=(key,fallback)=>linear(config[key]==='original'?fallback:config[key]);
  if(!accessories&&options.anchor&&(config.eyewear!=='none'||config.headwear!=='none'))accessories=headEquipment(model,options.anchor);
  if(accessories)accessories.apply(config);
  for(const {uniforms,third}of materials){uniforms.stAvatarSkin.value.copy(color('skinTone',ref.skin));uniforms.stAvatarHair.value.copy(color('hairColor',ref.hair));uniforms.stAvatarThird.value.copy(color(third,third==='eyeColor'?ref.eyes:third==='bottomColor'?ref.bottom:ref.top));uniforms.stAvatarAmount.value.set(config.skinTone==='original'?0:1,config.hairColor==='original'?0:1,config[third]==='original'?0:1);uniforms.stAvatarPattern.value=OUTFITS.indexOf(config.outfitStyle);}
  const point=new THREE.Vector3();
  for(const item of geometries){const {geometry,base,eyes,kind}=item,array=geometry.attributes.position.array;
   for(let i=0;i<array.length;i+=3){point.fromArray(base,i);const neck=smooth(-.14,-.065,point.y),jaw=Math.exp(-Math.pow((point.y+.073)/.045,2))*neck;point.x*=1+config.face.width*.12*neck+config.face.jaw*.14*jaw;
    point.x*=1+config.face.cheeks*.08*Math.exp(-Math.pow((point.y+.035)/.04,2));point.x*=1+config.face.ears*.18*smooth(.06,.085,Math.abs(point.x));point.y*=1+config.face.height*.08*neck;point.y-=config.face.chin*.009*Math.exp(-Math.pow((point.y+.11)/.025,2));
    if(!eyes[i/3])point.z-=config.face.nose*.008*Math.exp(-Math.pow(point.x/.025,2)-Math.pow((point.y+.03)/.028,2)-Math.pow((point.z+.042)/.045,2));
    if(kind==='hair'&&config.hairStyle!=='original'){const influence=smooth(.018,.065,point.y)*.7+smooth(.07,.13,point.z)*smooth(-.065,.015,point.y)*.3,factor=(config.hairStyle==='compact'?-.20:.18)*Math.min(1,influence);point.x*=1+factor;point.y=.025+(point.y-.025)*(1+factor);point.z=.055+(point.z-.055)*(1+factor);}
    if(kind==='hair'&&accessories&&config.headwear!=='none'){
      const rim=accessories.skullTop-.034;
      if(point.y>rim){
        const height=config.headwear==='cap'?.055:.080;
        point.y=Math.min(point.y,rim+.72*height);
        const radius=.94*Math.sqrt(1-((point.y-rim)/height)**2),depth=point.z-.017;
        const ratio=radius/Math.max(radius,Math.hypot(point.x/.107,depth/.119));
        point.x*=ratio;point.z=.017+depth*ratio;
      }
    }
    point.toArray(array,i);
   }
   geometry.attributes.position.needsUpdate=true;geometry.computeVertexNormals();geometry.computeBoundingSphere();
  }
  return config;
 }
 return{ready,apply,dispose(){if(disposed)return;disposed=true;for(const {geometry}of geometries)geometry.dispose();if(accessories)accessories.dispose();}};
}
