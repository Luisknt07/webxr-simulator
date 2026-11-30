import * as THREE from 'three';
import {normalizeAppearance,OUTFITS,GLOVE_SURFACES} from '../shared/avatar-appearance.cjs';
import {createHeadgear,measureHead,crownProfile,fitHair} from './AvatarHeadgear.js';
import {createWardrobe,uniformColor} from './AvatarWardrobe.js';

const references={
 'human-f07':{skin:'#d7b19b',hair:'#453026',top:'#49352b',bottom:'#555e68',eyes:'#4d6769'},
 'human-m04':{skin:'#a67e60',hair:'#24201b',top:'#282b25',bottom:'#555239',eyes:'#59402d'},
 'human-f04':{skin:'#ddbda4',hair:'#bfa477',top:'#4d362a',bottom:'#64604a',eyes:'#547379'},
 'human-m06':{skin:'#d2ae94',hair:'#59412f',top:'#b32c2b',bottom:'#35454b',eyes:'#4e6e77'}
};
const masks=new Map();
const smooth=(a,b,x)=>{const t=THREE.Math.clamp((x-a)/(b-a),0,1);return t*t*(3-2*t);};
const linear=hex=>new THREE.Color(hex).convertSRGBToLinear();
const luminance=color=>Math.max(.008,color.r*.2126+color.g*.7152+color.b*.0722);
let hairMask;

function loadMask(id,kind){
 if(kind==='hair'){
  if(!hairMask){hairMask=new THREE.DataTexture(new Uint8Array([0,255,0]),1,1,THREE.RGBFormat);hairMask.needsUpdate=true;}
  return Promise.resolve(hairMask);
 }
 const key=id+':'+kind;
 if(!masks.has(key))masks.set(key,new Promise((resolve,reject)=>new THREE.TextureLoader().load(
  new URL('packages/tools/collaboration/assets/humans/'+id+'-'+kind+'-mask.png',document.baseURI).href,
  texture=>{texture.flipY=false;texture.encoding=THREE.LinearEncoding;resolve(texture);},undefined,reject
 )).catch(error=>{masks.delete(key);throw error;}));
 return masks.get(key);
}

const APPEARANCE_COLOR=`
 bool longClothing=stAvatarPattern>5.5;
 if(longClothing && stAvatarTorso>.5 && stAvatarSeated<.5 && stAvatarRest.y<stAvatarUniformHem)discard;
 vec3 stWeights = texture2D(stAvatarMask, vUv).rgb;
 stWeights /= max(1.0, stWeights.r + stWeights.g + stWeights.b);
 float garmentSkin=stWeights.r;
 if(stAvatarFootwear>0.5)stWeights.b*=smoothstep(-1.58,-1.54,stAvatarRest.y);
 float stGarment=stWeights.b*stAvatarTop;
 float stLum=dot(diffuseColor.rgb,vec3(0.2126,0.7152,0.0722));
 if(stAvatarEyes>0.5)stWeights.b*=smoothstep(0.015,0.07,max(diffuseColor.r,max(diffuseColor.g,diffuseColor.b))-min(diffuseColor.r,min(diffuseColor.g,diffuseColor.b)))*(1.0-smoothstep(0.18,0.42,stLum))*smoothstep(0.006,0.025,stLum);
 stWeights.r*=smoothstep(0.005,0.055,diffuseColor.r-diffuseColor.b);
 stWeights*=stAvatarAmount;
 vec3 stShade=clamp(vec3(stLum)/stAvatarReference,vec3(0.06),vec3(2.5));
 stShade.g=min(stShade.g,1.45);
 if(stAvatarEyes>0.5)stShade.b=min(stShade.b,1.1);
 diffuseColor.rgb=diffuseColor.rgb*(1.0-clamp(stWeights.r+stWeights.g+stWeights.b,0.0,1.0))+stWeights.r*stAvatarSkin*stShade.r+stWeights.g*stAvatarHair*stShade.g+stWeights.b*stAvatarThird*stShade.b;
 if(stAvatarPattern>0.5&&stAvatarPattern<2.5&&stGarment>0.01){
  float band=stAvatarPattern<1.5?1.0-smoothstep(0.013,0.022,min(abs(stAvatarRest.y+0.43),abs(stAvatarRest.y+0.58))):smoothstep(0.42,0.58,fract(stAvatarRest.y*22.0));
  diffuseColor.rgb=mix(diffuseColor.rgb,stAvatarPattern<1.5?vec3(0.68,0.73,0.62):diffuseColor.rgb*0.38,band*stGarment*0.85);
 }
 if(stAvatarPattern>4.5&&stAvatarPattern<5.5&&stAvatarTorso>.5){
  float seam=(1.0-smoothstep(.004,.009,abs(stAvatarRest.x)))*(1.0-smoothstep(.018,.085,stAvatarRest.z));
  diffuseColor.rgb*=1.0-seam*stGarment*.33;
 }
 if(stAvatarPattern>6.5&&stAvatarStockings!=0.0){
  float hosiery=smoothstep(stAvatarStockings-0.015,stAvatarStockings+0.006,stAvatarRest.y);
  vec3 knit=stAvatarThird*(0.87+0.13*abs(sin(stAvatarRest.y*670.0)));
  diffuseColor.rgb=mix(diffuseColor.rgb,knit,hosiery);
 }
 if(longClothing&&stAvatarClothPart>0.5){
  float y=stAvatarRest.y, x=abs(stAvatarRest.x);
  float front=1.0-smoothstep(0.015,0.115,stAvatarRest.z);
  float thread=0.93+0.07*abs(sin(stAvatarRest.x*780.0)*sin(y*580.0));
  float shade=thread*(0.86+0.14*smoothstep(0.015,0.32,stLum));
  float coverage=1.0-smoothstep(0.15,0.65,garmentSkin);
  if(stAvatarClothPart>1.5){
   // When seated the hem follows the existing thigh surface, clear of the rim and pedals.
   float lap=stAvatarUniformHem-0.22+0.035*front;
   float opening=0.015+0.063*(1.0-smoothstep(lap,stAvatarUniformHem,y));
   float split=stAvatarPattern<6.5?mix(1.0,smoothstep(opening-0.004,opening+0.005,x),front):1.0;
   coverage=stAvatarSeated*split*smoothstep(lap-0.006,lap+0.003,y);
  }else if(stAvatarTorso>.5 && stAvatarPattern<6.5){
   float buttons=1.0-smoothstep(0.002,0.004,length(vec2(stAvatarRest.x+0.015,mod(y-stAvatarUniformHem,0.080)-0.040)));
   float lapel=(1.0-smoothstep(0.005,0.013,abs(x-(0.065+(y+0.40)*0.38))))*smoothstep(-0.48,-0.37,y)*step(y,-0.19);
   float pocket=(1.0-smoothstep(0.002,0.005,abs(y+0.375)))*step(0.075,stAvatarRest.x)*step(stAvatarRest.x,0.147);
   shade*=1.0-front*max(max(lapel*0.24,buttons*0.4),pocket*0.25);
  }
  diffuseColor.rgb=mix(diffuseColor.rgb,stAvatarUniformCloth*shade,coverage);
 }
 if(stAvatarGloved>0.5){
  float weave=0.91+0.09*abs(sin(stAvatarRest.x*720.0)*sin(stAvatarRest.y*860.0));
  diffuseColor.rgb=stAvatarGlove*weave;
 }
`;

function bindColor(mesh,kind,part,reference,id,waist,seated){
 const third=kind==='head'?'eyeColor':part==='legs'?'bottomColor':'topColor';
 const thirdRef=kind==='head'?reference.eyes:part==='legs'?reference.bottom:reference.top;
 const uniforms={
  stAvatarMask:{value:null},stAvatarSkin:{value:linear(reference.skin)},stAvatarHair:{value:linear(reference.hair)},
  stAvatarThird:{value:linear(thirdRef)},stAvatarAmount:{value:new THREE.Vector3()},
  stAvatarReference:{value:new THREE.Vector3(luminance(linear(reference.skin)),luminance(linear(reference.hair)),luminance(linear(thirdRef)))},
  stAvatarEyes:{value:kind==='head'?1:0},stAvatarPattern:{value:0},stAvatarTop:{value:kind==='body'&&third==='topColor'?1:0},
  stAvatarTorso:{value:kind==='body'&&part==='torso'?1:0},stAvatarFootwear:{value:part==='legs'&&id.startsWith('human-m')?1:0},
  stAvatarGloved:{value:0},stAvatarGlove:{value:new THREE.Color()},stAvatarUniformHem:{value:waist},stAvatarUniformCloth:{value:new THREE.Color()},
  stAvatarStockings:{value:part==='legs'?(id.startsWith('human-f')?-1.32:-1.58):0},stAvatarSeated:seated,
  stAvatarClothPart:{value:kind!=='body'?0:part==='legs'?2:['torso','leftArm','rightArm'].includes(part)?1:0}
 };
 const material=mesh.material;
 material.onBeforeCompile=shader=>{
  Object.assign(shader.uniforms,uniforms);
  shader.vertexShader=shader.vertexShader.replace('#include <common>','#include <common>\nvarying vec3 stAvatarRest;').replace('#include <begin_vertex>','#include <begin_vertex>\nstAvatarRest=position;');
  shader.fragmentShader=shader.fragmentShader.replace('#include <common>',`#include <common>
   uniform sampler2D stAvatarMask;
   uniform vec3 stAvatarSkin,stAvatarHair,stAvatarThird,stAvatarAmount,stAvatarReference,stAvatarGlove,stAvatarUniformCloth;
   uniform float stAvatarEyes,stAvatarPattern,stAvatarTop,stAvatarTorso,stAvatarFootwear,stAvatarGloved,stAvatarUniformHem,stAvatarStockings,stAvatarClothPart,stAvatarSeated;
   varying vec3 stAvatarRest;`).replace('#include <map_fragment>','#include <map_fragment>\n'+APPEARANCE_COLOR);
 };
 material.needsUpdate=true;
 material.userData.avatarAppearance=uniforms;
 return {uniforms,kind,third,material,hand:part==='leftHand'||part==='rightHand',roughness:material.roughness};
}

function eyelids(mesh,geometry){
 const {skinIndex,skinWeight,position}=geometry.attributes;
 const eyes=[];
 for(let i=0;i<position.count;i++){
  let weight=0;
  for(let k=0;k<4;k++){
   const bone=mesh.skeleton.bones[skinIndex.array[i*4+k]];
   if(bone&&/(?:L|R)Eye$/.test(bone.userData.name||bone.name))weight+=skinWeight.array[i*4+k];
  }
  eyes.push(weight>.55);
 }
 return eyes;
}

function sculptFace(row,config){
 const {geometry,base,eyes,kind}=row,array=geometry.attributes.position.array;
 const point=new THREE.Vector3(),face=config.face;
 for(let i=0;i<array.length;i+=3){
  point.fromArray(base,i);
  const neck=smooth(-.14,-.065,point.y),jaw=Math.exp(-Math.pow((point.y+.073)/.045,2))*neck;
  point.x*=1+face.width*.12*neck+face.jaw*.14*jaw;
  point.x*=1+face.cheeks*.08*Math.exp(-Math.pow((point.y+.035)/.04,2));
  point.x*=1+face.ears*.18*smooth(.06,.085,Math.abs(point.x));
  point.y*=1+face.height*.08*neck;point.y-=face.chin*.009*Math.exp(-Math.pow((point.y+.11)/.025,2));
  if(!eyes[i/3])point.z-=face.nose*.008*Math.exp(-Math.pow(point.x/.025,2)-Math.pow((point.y+.03)/.028,2)-Math.pow((point.z+.042)/.045,2));
  if(kind==='hair'&&config.hairStyle!=='original'){
   const influence=smooth(.018,.065,point.y)*.7+smooth(.07,.13,point.z)*smooth(-.065,.015,point.y)*.3;
   const factor=(config.hairStyle==='compact'?-.20:.18)*Math.min(1,influence);
   point.x*=1+factor;point.y=.025+(point.y-.025)*(1+factor);point.z=.055+(point.z-.055)*(1+factor);
  }
  point.toArray(array,i);
 }
}

function sculptBuild(row,body){
 if(!row.geometry){
  if(!body.build&&!body.shoulders)return;
  row.geometry=row.source.geometry.clone();row.source.geometry=row.geometry;
  row.base=row.geometry.attributes.position.array.slice();row.normals=row.geometry.attributes.normal.array.slice();
 }
 const {position,normal}=row.geometry.attributes,base=row.base,normalVector=new THREE.Vector3();
 for(let i=0;i<position.count;i++){
  const x=base[i*3],y=base[i*3+1],z=base[i*3+2];
  const height=smooth(-1.02,-.57,y)*(1-smooth(-.18,-.115,y)),edge=1-smooth(.24,.43,Math.abs(x));
  const shoulder=Math.max(0,1-Math.abs(y+.26)/.15);
  const width=1+edge*(body.build*.091*height+body.shoulders*.079*shoulder);
  const depth=1+body.build*.115*height*edge;
  position.setXYZ(i,x*width,y,.078+(z-.078)*depth);
  normalVector.fromArray(row.normals,i*3);normalVector.x/=width;normalVector.z/=depth;normalVector.normalize();
  normal.setXYZ(i,normalVector.x,normalVector.y,normalVector.z);
 }
 position.needsUpdate=true;normal.needsUpdate=true;
}

/** Geometry is owned by the avatar instance; the shared GLBs retain their skinning and UVs. */
export function createHumanAppearance(model,id,options={}){
 const reference=references[id],materials=[],head=[],body=[];
 const wardrobe=createWardrobe(model),seated={value:0};
 model.updateMatrixWorld(true);
 model.traverse(mesh=>{
  if(!mesh.isSkinnedMesh)return;
  let parent=mesh;while(parent&&!parent.userData.avatarPart)parent=parent.parent;
  const part=parent?.userData.avatarPart,kind=/opacity/.test(mesh.material.name)?'hair':/head/.test(mesh.material.name)?'head':'body';
  materials.push(bindColor(mesh,kind,part,reference,id,wardrobe.waist,seated));
  if(part==='head'){
   const geometry=mesh.geometry.clone();mesh.geometry=geometry;
   head.push({geometry,base:geometry.attributes.position.array.slice(),eyes:eyelids(mesh,geometry),kind});
  }else if(['torso','legs','leftArm','rightArm'].includes(part))body.push({source:mesh});
 });
 let gear,disposed=false,faceKey,bodyKey,fit,headRevision=0,bodyRevision=0;
 const ready=Promise.all(materials.map(async entry=>{entry.uniforms.stAvatarMask.value=await(options.loadMask||loadMask)(id,entry.kind);}));
 function apply(input){
  if(disposed)return;
  const config=normalizeAppearance(input),color=(key,fallback)=>linear(config[key]==='original'?fallback:config[key]);
  const glove=GLOVE_SURFACES[config.gloves];
  const dress=config.outfitStyle==='dress',cloth=linear(uniformColor(config));
  for(const {uniforms,third,hand,material,roughness}of materials){
   uniforms.stAvatarSkin.value.copy(color('skinTone',reference.skin));uniforms.stAvatarHair.value.copy(color('hairColor',reference.hair));
   uniforms.stAvatarThird.value.copy(color(third,third==='eyeColor'?reference.eyes:third==='bottomColor'?(dress?'#292d34':reference.bottom):reference.top));
   uniforms.stAvatarAmount.value.set(config.skinTone==='original'?0:1,config.hairColor==='original'?0:1,config[third]==='original'?0:1);
   uniforms.stAvatarPattern.value=OUTFITS.indexOf(config.outfitStyle);
   uniforms.stAvatarUniformCloth.value.copy(cloth);
   if(hand){uniforms.stAvatarGloved.value=glove?1:0;material.roughness=glove?glove.roughness:roughness;if(glove)uniforms.stAvatarGlove.value.copy(linear(glove.color));}
  }
  const nextFace=JSON.stringify([config.face,config.hairStyle,config.headwear]);
  if(nextFace!==faceKey){
   head.forEach(row=>sculptFace(row,config));
   fit=measureHead(head.filter(row=>row.kind==='head').map(row=>row.geometry));
   if(config.headwear!=='none'){
    const crown=crownProfile(fit,config.headwear==='cap'),point=new THREE.Vector3();
    for(const row of head)for(let i=0,array=row.geometry.attributes.position.array;i<array.length;i+=3){point.fromArray(array,i);fitHair(point,crown);point.toArray(array,i);}
   }
   for(const row of head){row.geometry.attributes.position.needsUpdate=true;row.geometry.computeVertexNormals();row.geometry.computeBoundingSphere();}
   faceKey=nextFace;headRevision++;
  }
  if(!gear&&options.anchor&&[config.eyewear,config.headwear,config.facewear].some(value=>value!=='none'))gear=createHeadgear(options.anchor);
  if(gear)gear.apply(config,fit,headRevision);
  const nextBody=JSON.stringify(config.body);
  if(nextBody!==bodyKey){body.forEach(row=>sculptBuild(row,config.body));bodyKey=nextBody;bodyRevision++;}
  wardrobe.apply(config,bodyRevision);
  return config;
 }
 return {ready,apply,syncVisibility(isSeated){seated.value=isSeated?1:0;wardrobe.syncVisibility(isSeated);},dispose(){
  if(disposed)return;disposed=true;wardrobe.dispose();if(gear)gear.dispose();
  for(const {geometry}of [...head,...body])if(geometry)geometry.dispose();
 }};
}
