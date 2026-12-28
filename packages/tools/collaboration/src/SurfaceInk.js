import sketch from '../shared/sketch.cjs';
import * as THREE from 'three';
import {getGeometryTree} from '../../../render-three/src/GeometryAcceleration.js';
import {installMeshRaycast} from '../../../render-three/src/AcceleratedMeshRaycast.js';

const V=THREE.Vector3;
const background=/^(bg|background|sky|skybox|skydome|environment|flare|teleport|door|portal|panorama)$/i;
const usable=o=>o.visible && !o.userData.editorHelper && !o.userData.editorRuntimeHelper &&
  !o.userData.editorGeometryReplaced && !o.userData.workshopBillboard && !o.userData.spatialPanelControls;

// Paths survive a scene reload. Prefer the authored object's identity over
// sibling order. Geometry size guards against replay onto a replacement.
function keyFor(mesh,root,scope) {
  let path='';
  for(let o=mesh;o;o=o.parent){
    if(o.userData.editorId){path='id:'+o.userData.editorId+path;break;}
    if(o===root)break;
    let ordinal=0;
    for(const sibling of o.parent.children){
      if(sibling===o)break;
      if(sibling.name===o.name && !sibling.userData.editorRuntimeHelper)ordinal++;
    }
    path='/'+o.name+':'+ordinal+path;
  }
  const g=mesh.geometry, text=scope+'|'+path+'|'+g.attributes.position.count+'|'+(g.index?.count||0);
  let hash=2166136261;
  for(let i=0;i<text.length;i++)hash=Math.imul(hash^text.charCodeAt(i),16777619);
  return 'ink-'+(hash>>>0).toString(36);
}

function material(stroke) {
  const variants={spray:1,oil:2,pencil:3,brush:4,highlight:5};
  return new THREE.ShaderMaterial({
    uniforms:{pigment:{value:new THREE.Color(stroke.color).convertSRGBToLinear()},
      strength:{value:stroke.opacity??1},tool:{value:variants[stroke.brush]||0}},
    extensions:{derivatives:true},transparent:true,depthTest:true,depthWrite:false,polygonOffset:true,
    polygonOffsetFactor:-1,polygonOffsetUnits:-1,side:THREE.DoubleSide,
    vertexShader:`
      attribute vec4 nib;
      attribute vec3 flow;
      varying vec3 profile;
      varying vec3 facing;
      varying vec3 eye;
      varying vec4 ink;
      varying vec3 localPoint;
      void main(){
        ink=nib;
        profile=flow;
        facing=normalMatrix*normal;
        eye=-(modelViewMatrix*vec4(position,1.)).xyz;
        localPoint=position;
        #ifdef BAKE_INK
          gl_Position=vec4(uv*2.-1.,0.,1.);
        #else
          gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
        #endif
      }`,
    fragmentShader:`
      varying vec3 profile;
      varying vec3 facing;
      varying vec3 eye;
      uniform vec3 pigment;
      uniform float strength;
      uniform int tool;
      varying vec4 ink;
      varying vec3 localPoint;
      float grain(vec3 p){
        vec3 b=fract(floor(p)*vec3(.1031,.1030,.0973));
        b+=dot(b,b.yxz+33.33);
        return fract((b.x+b.y)*b.z);
      }
      void main(){
        vec3 d=ink.xyz;
        float u=ink.w>.0001 ? clamp(d.x/ink.w,0.,1.) : 1.;
        float radius=mix(profile.x,profile.y,u);
        d.x-=u*ink.w;
        d/=max(radius,.001);
        float r=length(d);
        float fibreScale=1.-smoothstep(.025,.16,fwidth(d.y));
        if(r>1. || abs(d.z)>.5)discard;
        float a=strength*(1.-smoothstep(.84,1.,r));
        vec3 N=normalize(facing),V=normalize(eye),L=normalize(vec3(-.35,.65,.72));
        float light=.63+.37*max(0.,dot(N,L));
        #ifdef BAKE_INK
          light=1.;
        #endif
        vec3 col=pigment*light;
        // Grain is sampled on the object, never in screen coordinates.
        float n=grain(localPoint*1800.);
        if(tool==1){
          // Integral of a soft nozzle along the segment. Adjacent samples
          // share the dose, so a dense input stream doesn't leave beads.
          float pass=profile.z;
          float dose;
          if(ink.w<.0001){
            dose=(.38+5.2*pass)*exp(-4.4*r*r);
          }else{
            float left=clamp(3.6*ink.x/radius,-12.,12.);
            float right=clamp(3.6*(ink.x-ink.w)/radius,-12.,12.);
            float mass=1./(1.+exp(-left))-1./(1.+exp(-right));
            dose=mass*exp(-4.4*dot(d.yz,d.yz))*(.46+5.*min(.62,pass));
            vec3 tip=(ink.xyz-vec3(ink.w,0.,0.))/profile.y;
            dose+=max(0.,pass-.62)*11.*exp(-4.4*dot(tip,tip));
          }
          a=(1.-exp(-strength*dose*(.96+.08*n)))*(1.-smoothstep(.82,1.,r));
        }else if(tool==2 || tool==4){
          float bristle=sin(d.y*49.+.6*sin(d.y*29.)+.32*n);
          float ridge=(bristle*.56+sin(d.y*91.)*.26)*fibreScale+sin(d.y*19.)*.18;
          if(tool==2){
            col*=.91+.23*ridge;
            float sheen=pow(max(0.,dot(N,normalize(L+V))),20.);
            #ifdef BAKE_INK
              sheen=0.;
            #endif
            col+=vec3(.19,.16,.12)*(pow(max(0.,ridge),3.)+.7*sheen);
            a*=.95+.05*n;
          }else a*=.86+.11*ridge+.03*n;
        }else if(tool==3)a*=.35+.65*n;
        else if(tool==5)a*=.34;
        gl_FragColor=vec4(col,a);
        #include <tonemapping_fragment>
        #include <encodings_fragment>
      }`
  });
}

// Clip unusually large faces before rasterization. All new vertices are
// interpolated on the ORIGINAL triangle, including at UV seams.
function clip(poly,axis,sign,limit) {
  const result=[];
  let prev=poly[poly.length-1],a=prev[axis]*sign-limit;
  for(const point of poly) {
    const b=point[axis]*sign-limit;
    if((a>0)!==(b>0)){
      const t=a/(a-b);
      result.push(prev.map((v,i)=>v+(point[i]-v)*t));
    }
    if(b<=0)result.push(point);
    prev=point;a=b;
  }
  return result;
}

export function surfacePatch(mesh,stroke,bake=false) {
  const g=mesh.geometry,index=g.index,pos=g.attributes.position,tree=getGeometryTree(g);
  const vertices=[],nibs=[],normals=[],flow=[],normalMatrix=new THREE.Matrix3().getNormalMatrix(mesh.matrixWorld);
  const inv=new THREE.Matrix4().getInverse(mesh.matrixWorld);
  const linear=new THREE.Matrix3().setFromMatrix4(mesh.matrixWorld);
  const frame=new THREE.Triangle(),box=new THREE.Box3(),normal=new V(),side=new V(),along=new V(),tmp=new V();
  const baseRadius=stroke.width*.5,scale=inv.getMaxScaleOnAxis();
  const spray=stroke.brush==='spray';
  const sizeAt=i=>baseRadius*(spray ? stroke.spread?.[i]??1 : sketch.footprint(stroke.brush,stroke.pressure?.[i]));
  const points=stroke.points,faces=stroke.faces,uvs=[],layers=[];
  const uv=bake&&g.attributes.uv;
  if(bake&&!uv)return null;
  const read=(v,i)=>v.fromBufferAttribute(pos,index?index.getX(i):i);
  let r0,r1,dose;
  function record(p){
    vertices.push(p[0],p[1],p[2]);nibs.push(p[3],p[4],p[5],p[6]);
    normals.push(p[7],p[8],p[9]);flow.push(r0,r1,dose);
    if(uv)uvs.push(p[10],p[11]);
  }
  const faceNormal=new V(),smooth=new V();
  let prev=null;
  for(let i=0;i<points.length;i++){
    const from=sizeAt(Math.max(0,i-1)),to=sizeAt(i);
    const radius=Math.max(from,to),localPad=radius*scale;
    r0=from/radius;r1=to/radius;dose=stroke.pressure?.[i]??0;
    const face=faces[i]*3;
    if(face+2>=(index?index.count:pos.count))return null;
    read(frame.a,face);read(frame.b,face+1);read(frame.c,face+2);
    const tip=new V().fromArray(points[i]);
    if(frame.closestPointToPoint(tip,tmp).distanceTo(tip)>.00015)return null;
    // The first segment includes its start cap. Only a deliberate stationary
    // spray needs another impression there.
    if(!i&&points.length>1&&(!spray||!dose)){prev=tip;continue;}
    frame.getNormal(normal).applyMatrix3(normalMatrix).normalize();
    let start=prev||tip;
    along.subVectors(tip,start).applyMatrix3(linear);
    if(along.lengthSq()>.126**2){start=tip;along.set(0,0,0);}
    const length=along.length()/radius;
    if(length<.0001)along.set(Math.abs(normal.x)<.85?1:0,Math.abs(normal.x)<.85?0:1,0).projectOnPlane(normal);
    along.normalize();
    side.crossVectors(normal,along).normalize();
    if(side.lengthSq()<.5)continue;
    normal.crossVectors(along,side).normalize();
    // Cut neighbouring brush segments on their common bisector. Overlapping
    // round ends otherwise darken and widen the paint at every pointer event.
    const limits=[[3,1,length+1],[3,-1,1],[4,1,1],[4,-1,1],[5,1,.5],[5,-1,.5]];
    const joins=[];
    if(length>.0001&&sketch.flexible(stroke.brush)){
      for(const sign of [-1,1]){
        const neighbour=points[sign<0?i-2:i+1];
        if(!neighbour)continue;
        const axis=new V().fromArray(neighbour).sub(sign<0?start:tip).applyMatrix3(linear).multiplyScalar(sign);
        if(axis.lengthSq()>.126**2||axis.normalize().dot(along)<.25)continue;
        axis.add(along);
        limits.push([(uv?12:10)+joins.length,sign,0]);
        joins.push([axis,sign<0?0:length*axis.dot(along)]);
      }
    }
    function vertex(v,j) {
      if(g.attributes.normal)smooth.fromBufferAttribute(g.attributes.normal,index?index.getX(j):j);
      if(!g.attributes.normal||smooth.lengthSq()<.01)smooth.copy(faceNormal);
      tmp.subVectors(v,start).applyMatrix3(linear).multiplyScalar(1/radius);
      const out=[v.x,v.y,v.z,tmp.dot(along),tmp.dot(side),tmp.dot(normal),length,smooth.x,smooth.y,smooth.z];
      if(uv){const k=index?index.getX(j):j;out.push(uv.getX(k),uv.getY(k));}
      for(const [axis,d] of joins)out.push(tmp.dot(axis)-d);
      return out;
    }
    box.setFromPoints([start,tip]).expandByScalar(localPad);
    tree.query(box,(triangle,offset)=>{
      triangle.getNormal(faceNormal);
      if(offset!==face && tmp.copy(faceNormal).applyMatrix3(normalMatrix).normalize().dot(normal)<.18)return;
      let poly=[vertex(triangle.a,offset),vertex(triangle.b,offset+1),vertex(triangle.c,offset+2)];
      for(const [axis,sign,limit] of limits){
        if(poly.some(p=>p[axis]*sign>limit))poly=clip(poly,axis,sign,limit);
        if(poly.length<3)return;
      }
      for(let j=2;j<poly.length;j++){record(poly[0]);record(poly[j-1]);record(poly[j]);}
      if(vertices.length>=180000)flush();
    });
    prev=tip;
  }
  flush();
  if(!layers.length)return null;
  if(layers.length===1)return layers[0];
  const group=new THREE.Group();
  for(const layer of layers)group.add(layer);
  return group;

  function flush(){
    if(!vertices.length)return;
    const geometry=new THREE.BufferGeometry();
    geometry.setAttribute('position',new THREE.Float32BufferAttribute(vertices,3));
    geometry.setAttribute('normal',new THREE.Float32BufferAttribute(normals,3));
    geometry.setAttribute('flow',new THREE.Float32BufferAttribute(flow,3));
    geometry.setAttribute('nib',new THREE.Float32BufferAttribute(nibs,4));
    if(uv)geometry.setAttribute('uv',new THREE.Float32BufferAttribute(uvs,2));
    const layer=new THREE.Mesh(geometry,material(stroke));
    if(bake){
      layer.material.defines={BAKE_INK:1};
      layer.material.depthTest=false;
      layer.material.toneMapped=false;
      layer.frustumCulled=false;
    }
    vertices.length=normals.length=nibs.length=flow.length=uvs.length=0;
    layer.name='Pintura sobre superficie';
    layer.userData.editorRuntimeHelper=true;
    layer.raycast=()=>{};
    layers.push(layer);
  }
}

export default class SurfaceInk {
  constructor(view) {
    this.view=view;
    this.raycaster=new THREE.Raycaster();
    this.raycaster.far=8;
    this.targets=new Map();
    this.keys=new WeakMap();
    this.layers=new Map();this.paintOrder=0;
    this.inverse=new THREE.Matrix4();
  }

  collect(){
    const w=this.view.workshop,ctx=w.ctx;
    const scene=ctx.editorRoots?.[ctx.roomId] || w.studio.editor.root || ctx.scene;
    this.targets.clear();
    const register=(root,scope)=>{
      const visit=o=>{
        if(!o || o===ctx.cameraRig || o===ctx.camera || o===this.view.group ||
           o!==root && !usable(o) || background.test(o.name))return;
        if(o.isMesh && o.geometry?.attributes?.position && !o.isInstancedMesh && !o.isSkinnedMesh &&
           !o.geometry.morphAttributes?.position?.length && !o.material?.isShaderMaterial &&
           !o.userData.workshopAction && !o.userData.workshopBoard && !o.userData.workshopBrowserScreen){
          const id=keyFor(o,root,scope);
          this.targets.set(id,o);this.keys.set(o,id);
          if(o.geometry.attributes.position.count>1500)installMeshRaycast(o,getGeometryTree);
        }
        for(const child of o.children)visit(child);
      };
      visit(root);
    };
    register(scene,ctx.roomId||'room');
    for(const [id,entry] of this.view.nodes)if(entry.item.kind==='module')register(entry.node,'module:'+id);
    this.collected=true;
  }

  visible(mesh) {
    const {ctx,studio}=this.view.workshop;
    for(let o=mesh;o;o=o.parent){
      if(!o.visible || o.userData.editorGeometryReplaced)return false;
      if(o===ctx.scene || o===studio.editor.root && !ctx.scene)return true;
    }
    return false;
  }

  pick(ray,refresh=false){
    if(!ray)return;
    if(refresh || !this.collected)this.collect();
    const rc=this.raycaster;
    rc.ray.copy(ray);
    let best;
    for(const mesh of this.targets.values()){
      if(!this.visible(mesh)||mesh.material.visible===false||mesh.material.opacity===0)continue;
      mesh.updateWorldMatrix(true,false);
      const hit=rc.intersectObject(mesh,false)[0];
      if(!hit || hit.distance<.005 || !Number.isInteger(hit.faceIndex) || best && hit.distance>=best.distance)continue;
      best=hit;
    }
    if(!best)return;
    const object=best.object;
    const local=object.worldToLocal(best.point.clone());
    if(Math.max(Math.abs(local.x),Math.abs(local.y),Math.abs(local.z))>1000)return;
    return {id:this.keys.get(object),local:local.toArray(),world:best.point,face:best.faceIndex,
      normal:best.face.normal.clone().applyMatrix3(new THREE.Matrix3().getNormalMatrix(object.matrixWorld)).normalize()};
  }

  bind(node,stroke){
    node.matrixAutoUpdate=false;
    node.visible=false;
    this.layers.set(node,{stroke});
    this.update(node,this.layers.get(node));
  }
  update(node,entry){
    if(!this.collected)this.collect();
    const object=this.targets.get(entry.stroke.surface);
    node.visible=!!object && this.visible(object) && object.material.visible!==false && object.material.opacity!==0;
    if(!node.visible)return;
    object.updateWorldMatrix(true,false);
    if(entry.geometry!==object.geometry || entry.object!==object){
      if(entry.mesh)this.view.disposeNode(entry.mesh);
      entry.geometry=object.geometry;entry.object=object;
      entry.mesh=surfacePatch(object,entry.stroke);
      if(entry.mesh){
        // Transparent paint follows deposition order, independently of the eye.
        entry.mesh.traverse(o=>{if(o.isMesh)o.renderOrder=++this.paintOrder;});
        node.add(entry.mesh);
      }
    }
    node.matrix.multiplyMatrices(this.inverse.getInverse(this.view.group.matrixWorld),object.matrixWorld);
    node.matrixWorldNeedsUpdate=true;
  }
  tick(){
    if(!this.layers.size)return;
    const w=this.view.workshop;
    if(this.version!==w.studio.editor.changeVersion){
      this.version=w.studio.editor.changeVersion;
      this.collected=false;
    }
    this.view.group.updateWorldMatrix(true,false);
    for(const [node,entry] of this.layers){
      if(!node.parent)this.layers.delete(node);
      else this.update(node,entry);
    }
  }
  clear(){
    this.layers.clear();
    this.targets.clear();
    this.collected=false;
  }
}
