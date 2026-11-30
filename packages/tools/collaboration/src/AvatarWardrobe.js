import * as THREE from 'three';

const clamp=THREE.Math.clamp;
const partOf=node=>{
 for(let current=node;current;current=current.parent)if(current.userData.avatarPart)return current.userData.avatarPart;
 return '';
};
const boneName=bone=>bone.userData.name||bone.name;
const clothColor=value=>new THREE.Color(value).convertSRGBToLinear();

const FABRIC=`
  float horizontal = wearPoint.y;
  float x = abs(wearPoint.x);
  float front = 1.0 - smoothstep(0.015, 0.10, wearPoint.z);
  float stitch = min(1.0,abs(sin(wearPoint.x*780.0)*sin(wearPoint.y*580.0)));
  diffuseColor.rgb *= 0.91 + stitch*0.09;
  if (wearStyle > 0.5 && wearStyle < 1.5) {
    float neckline = mix(0.012,0.118,smoothstep(-0.48,-0.175,horizontal));
    float armhole = mix(0.234,0.168,smoothstep(-0.43,-0.28,horizontal));
    if (horizontal < wearWaist || horizontal > -0.137 || x > armhole || x < neckline*front) discard;
    float stripes = max(1.0-smoothstep(0.014,0.019,abs(horizontal-(wearWaist+0.074))),1.0-smoothstep(0.014,0.019,abs(horizontal-(wearWaist+0.155))));
    float shoulders = (1.0-smoothstep(0.010,0.015,abs(x-0.135)))*smoothstep(-0.48,-0.38,horizontal);
    diffuseColor.rgb=mix(diffuseColor.rgb,vec3(0.59,0.64,0.66),max(stripes,shoulders)*0.93);
    float binding = max(1.0-smoothstep(0.003,0.007,horizontal-wearWaist),front*(1.0-smoothstep(0.003,0.007,x-neckline)));
    float pocket = front*step(0.079,wearPoint.x)*step(wearPoint.x,0.126)*step(-0.48,horizontal)*step(horizontal,-0.405);
    diffuseColor.rgb *= 1.0-max(binding*0.52,pocket*0.19);
  }
  if(wearStyle>1.5){
    float waist=1.0-smoothstep(0.006,0.020,abs(horizontal-wearWaist));
    diffuseColor.rgb *= 1.0-0.24*waist;
  }
`;

function fabric(style,name){
 const material=new THREE.MeshStandardMaterial({roughness:.86,skinning:true,side:THREE.DoubleSide});
 material.name=name;
 const uniforms={wearStyle:{value:style},wearWaist:{value:-.67}};
 material.onBeforeCompile=shader=>{
  Object.assign(shader.uniforms,uniforms);
  shader.vertexShader=shader.vertexShader.replace('#include <common>','#include <common>\nvarying vec3 wearPoint;').replace('#include <begin_vertex>','#include <begin_vertex>\nwearPoint=position;');
  shader.fragmentShader=shader.fragmentShader.replace('#include <common>','#include <common>\nvarying vec3 wearPoint;\nuniform float wearStyle, wearWaist;').replace('#include <color_fragment>','#include <color_fragment>\n'+FABRIC);
 };
 return {material,waist:uniforms.wearWaist};
}

export function uniformColor(config){
 return config.topColor==='original'?(config.outfitStyle==='lab-coat'?'#dce1e3':'#355571'):config.topColor;
}

function attach(source,name,geometry,material){
 const layer=new THREE.SkinnedMesh(geometry,material);
 layer.name=name;layer.position.copy(source.position);layer.quaternion.copy(source.quaternion);layer.scale.copy(source.scale);
 layer.bind(source.skeleton,source.bindMatrix);layer.frustumCulled=false;layer.raycast=()=>{};
 layer.userData.avatarWardrobe=true;source.parent.add(layer);
 return {source,layer};
}

function copySurface(row,thickness,revision){
 if(row.revision===revision&&row.thickness===thickness)return;
 row.revision=revision;row.thickness=thickness;
 const geometry=row.source.geometry;
 const position=geometry.attributes.position,normal=geometry.attributes.normal,destination=row.layer.geometry.attributes.position;
 const pa=new THREE.Vector3(),direction=new THREE.Vector3();
 const originalNormal=row.layer.geometry.attributes.normal;
 for(let i=0;i<position.count;i++){
  direction.fromBufferAttribute(normal,i).normalize();
  pa.fromBufferAttribute(position,i).addScaledVector(direction,thickness);
  destination.setXYZ(i,pa.x,pa.y,pa.z);originalNormal.setXYZ(i,direction.x,direction.y,direction.z);
 }
 destination.needsUpdate=true;originalNormal.needsUpdate=true;
}

function drape(source,measurements,hip,open){
 const {bones}=source.skeleton;
 const [pelvis,left,right]=['Bip01 Pelvis','Bip01 L Thigh','Bip01 R Thigh'].map(name=>bones.findIndex(bone=>boneName(bone)===name));
 const positions=[],weights=[],joints=[],indices=[],rows=9,columns=33;
 const point=new THREE.Vector3();
 for(let row=0;row<rows;row++){
  const t=row/(rows-1),y=hip+.084-t*(open?.399:.492);
  const band=row===0?.028:.053;
  const slice=[];
  for(const mesh of measurements){
   const p=mesh.geometry.attributes.position;
   for(let i=0;i<p.count;i++){
    point.fromBufferAttribute(p,i);
    if(Math.abs(point.y-y)<band&&Math.abs(point.x)<.29)slice.push(point.clone());
   }
  }
  const envelope=new THREE.Box3().setFromPoints(slice);
  const center=envelope.isEmpty()?.055:(envelope.min.z+envelope.max.z)*.5;
  const width=Math.max(.141,Math.abs(envelope.min.x)||.15,Math.abs(envelope.max.x)||.15);
  const safeWidth=Number.isFinite(width)?width:.17;
  const depth=clamp(envelope.isEmpty()?.108:(envelope.max.z-envelope.min.z)*.5,.067,.155);
  const expansion=slice.reduce((maximum,p)=>Math.max(maximum,Math.hypot(p.x/safeWidth,(p.z-center)/depth)),1);
  const rx=safeWidth*expansion+.010+(.012+.026*t)*t,rz=depth*expansion+.010+(open?.038:.024)*t;
  const opening=open?.035+.25*t:0;
  for(let index=0;index<columns;index++){
   const a=-Math.PI/2+opening+(2*Math.PI-2*opening)*index/(columns-1);
   const pleat=(1-Math.cos(8*a))*.003*t,x=rx*Math.cos(a)+pleat*Math.cos(a),z=center+(rz+pleat)*Math.sin(a);
   positions.push(x,y,z);
   const thigh=open?clamp((t-.10)*1.35,0,1):clamp((t-.17)*1.19,0,1);
   const rightShare=clamp(.5+x/(open?.080:.14),0,1);
   joints.push(pelvis,left,right,0);weights.push(1-thigh,thigh*(1-rightShare),thigh*rightShare,0);
   if(row&&index){const i=row*columns+index;indices.push(i-columns-1,i-columns,i-1,i-1,i-columns,i);}
  }
 }
 const geometry=new THREE.BufferGeometry();geometry.setIndex(indices);
 geometry.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));geometry.setAttribute('skinIndex',new THREE.Uint16BufferAttribute(joints,4));
 geometry.setAttribute('skinWeight',new THREE.Float32BufferAttribute(weights,4));geometry.computeVertexNormals();
 return geometry;
}

export function createWardrobe(model){
 const sources=[];let pelvis;
 model.traverse(node=>{
  if(node.isBone&&boneName(node)==='Bip01 Pelvis')pelvis=node;
  if(node.isSkinnedMesh&&/_body$/i.test(node.material.name))sources.push({node,part:partOf(node)});
 });
 const torso=sources.find(item=>item.part==='torso')?.node,legs=sources.find(item=>item.part==='legs')?.node;
 const hip=pelvis?model.worldToLocal(pelvis.getWorldPosition(new THREE.Vector3())).y:-.73;
 let vest,tail,vestFabric,hemFabric,lastRevision,tailStyle,settings,seated=false;
 function fitLayers(config,revision){
  if(!torso||!legs)return;
  settings=config;
  const long=config.outfitStyle==='lab-coat'||config.outfitStyle==='dress';
  const hasVest=config.vest!=='none';
  if(hasVest&&!vest){vestFabric=fabric(1,'Tejido de alta visibilidad');vest=attach(torso,'Chaleco reflectante ajustado',torso.geometry.clone(),vestFabric.material);}
  if(hasVest){
   vestFabric.waist.value=hip+.007;
   vestFabric.material.color.copy(clothColor(config.vest==='hi-vis-yellow'?'#c6d644':'#ef752b'));
   copySurface(vest,.016,revision);
  }
  if(long){
   const coat=config.outfitStyle==='lab-coat';
   if(!hemFabric)hemFabric=fabric(2,'Faldón de tela');
   hemFabric.material.color.copy(clothColor(uniformColor(config)));hemFabric.waist.value=hip+.075;
   if(!tail||lastRevision!==revision||tailStyle!==config.outfitStyle){
    if(tail){tail.layer.parent.remove(tail.layer);tail.layer.geometry.dispose();}
    tail=attach(legs,coat?'Faldones articulados de la bata':'Falda articulada del vestido',drape(legs,[torso,legs],hip,coat),hemFabric.material);
    tailStyle=config.outfitStyle;lastRevision=revision;
   }
  }
  syncVisibility();
 }
 function syncVisibility(seatedPose=seated){
  seated=seatedPose;
  if(!settings)return;
  const long=settings.outfitStyle==='lab-coat'||settings.outfitStyle==='dress';
  if(vest)vest.layer.visible=settings.vest!=='none'&&vest.source.visible;
  if(tail)tail.layer.visible=long&&!seated&&tail.source.visible;
 }
 return {apply:fitLayers,syncVisibility,waist:hip+.063,dispose(){
  for(const row of [vest,tail])if(row){row.layer.parent.remove(row.layer);row.layer.geometry.dispose();}
  for(const value of [vestFabric,hemFabric])if(value)value.material.dispose();
 }};
}
