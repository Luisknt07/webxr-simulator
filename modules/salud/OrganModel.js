import * as T from 'three';
import {GLTFLoader} from 'three/examples/jsm/loaders/GLTFLoader.js';
import {groupOf} from './functions/anatomia/catalog.js';

// A camera-relative studio light rig. Independent of the baked hall lighting
// and of the user's head orientation in an immersive session.
const colors=['#e87870','#f8b493','#ad5560','#f39385','#ffce98','#a84760','#d18581','#bb6172','#da9874','#af7266'];
const vertexShader=`
varying vec3 n;
void main(){
 n=normalMatrix*normal;
 gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);
}`;
const fragmentShader=`
varying vec3 n;
uniform vec3 tint;
void main(){
 vec3 N=normalize(n)*(gl_FrontFacing?1.:-1.);
 vec3 L=normalize(vec3(-.58,.78,.48)), V=vec3(0.,0.,1.);
 float rim=pow(1.-max(0.,dot(V,N)),3.);
 float diffuse=.21+.86*max(0.,.27+.73*dot(N,L));
 float spec=pow(max(0.,dot(N,normalize(L+V))),29.);
 gl_FragColor=vec4(tint*diffuse+vec3(.22,.19,.17)*spec+vec3(.12,.28,.31)*rim,1.);
 #include <tonemapping_fragment>
 #include <encodings_fragment>
}`;
function release(root){
  root.traverse(m=>{if(m.isMesh){m.geometry.dispose();m.material.dispose();}});
}

// The 283 brain meshes include very small nuclei. Batch by educational
// group, retaining source coordinates and using at most 16 draw calls.
function combine(meshes){
  const geometry=new T.BufferGeometry();
  const count=meshes.reduce((n,m)=>n+m.geometry.attributes.position.count,0);
  const points=new Float32Array(3*count),indices=[];
  let offset=0;
  for(const {geometry:g} of meshes){
    points.set(g.attributes.position.array,offset*3);
    for(const i of g.index.array)indices.push(i+offset);
    offset+=g.attributes.position.count;
  }
  geometry.setAttribute('position',new T.BufferAttribute(points,3));geometry.setIndex(indices);
  geometry.computeVertexNormals();geometry.computeBoundingBox();geometry.computeBoundingSphere();
  return geometry;
}

export async function loadOrgan(organ,signal){
  const file='modules/salud/assets/'+organ.id+'.glb';
  const response=await fetch(new URL(file,document.baseURI),{signal});
  if(!response.ok)throw Error('Modelo no disponible');
  const bytes=await response.arrayBuffer();
  const source=await new Promise((resolve,reject)=>new GLTFLoader().parse(bytes,'',g=>resolve(g.scene),reject));
  const group=new T.Group(),buckets=organ.parts.map(()=>[]);
  try{
    source.traverse(m=>{if(m.isMesh)buckets[groupOf(organ,m.name)].push(m);});
    const bounds=new T.Box3().setFromObject(source),center=bounds.getCenter(new T.Vector3());
    const diameter=bounds.getSize(new T.Vector3()).length();
    buckets.forEach((meshes,i)=>{
      const geometry=combine(meshes);
      geometry.translate(-center.x,-center.y,-center.z);
      geometry.scale(1/diameter,1/diameter,1/diameter);
      const origin=geometry.boundingBox.getCenter(new T.Vector3()),radius=geometry.boundingBox.getSize(new T.Vector3()).length();
      const tint=new T.Color(colors[i%colors.length]).convertSRGBToLinear();
      const material=new T.ShaderMaterial({uniforms:{tint:{value:tint.clone()}},vertexShader,fragmentShader,side:T.DoubleSide});
      const m=new T.Mesh(geometry,material);m.name=organ.parts[i][0];m.userData.anatomyPart=i;
      m.userData.style={origin,radius,tint};
      group.add(m);
    });
    return {group,center,diameter,dispose:()=>release(group)};
  }catch(e){release(group);throw e;}
  finally{release(source);}
}

// Replace the lobby's lightweight placeholder without replacing the original
// pick target, so its label, meeting visibility and cleanup stay in sync.
export async function previewOrgan(mesh,organ,yaw,signal){
  const asset=await loadOrgan(organ,signal);
  try{
    if(signal.aborted)return;
    const parts=asset.group.children,geometry=combine(parts);
    const colors=new Float32Array(geometry.attributes.position.count*3);
    let offset=0;
    for(const p of parts){
      const tint=p.material.uniforms.tint.value;
      for(let j=0;j<p.geometry.attributes.position.count;j++,offset+=3)tint.toArray(colors,offset);
    }
    geometry.setAttribute('color',new T.BufferAttribute(colors,3));
    const size=geometry.boundingBox.getSize(new T.Vector3());
    const s=.55/Math.max(size.x,size.y,size.z);
    geometry.scale(s,s,s);geometry.rotateY(yaw);
    mesh.position.y=1.082+size.y*s/2;
    mesh.geometry.dispose();mesh.material.dispose();
    mesh.geometry=geometry;
    mesh.material=new T.MeshPhongMaterial({vertexColors:T.VertexColors,shininess:19,side:T.DoubleSide});
  }finally{asset.dispose();}
}

export function displayParts(group,selection,mode){
  for(const [index,m] of group.children.entries()){
    const {origin,radius,tint}=m.userData.style;
    const chosen=index===selection;
    m.visible=mode!=='isolate'||chosen;
    m.scale.setScalar(mode==='isolate'?.83/radius:1);
    m.position.setScalar(0);
    if(mode==='isolate')m.position.copy(origin).multiplyScalar(-m.scale.x);
    if(mode==='explode')m.position.copy(origin).normalize().multiplyScalar(.19);
    const color=m.material.uniforms.tint.value;
    if(chosen)color.setHex(0x3fe6d1).convertSRGBToLinear();
    else color.copy(tint).multiplyScalar(selection<0?1:.57);
  }
}
