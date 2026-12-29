import * as THREE from 'three';
import {refinePatch} from './SculptRefine.js';
import {refitGeometryTree} from '../../../render-three/src/GeometryAcceleration.js';

const V=THREE.Vector3;
const active=new WeakMap();
// Inspection light stays in camera space. This view borrows the live
// geometry, never the original material or an exported texture.
export function clayPreview(geometry){
  const material=new THREE.ShaderMaterial({
    polygonOffset:true,polygonOffsetFactor:-1,polygonOffsetUnits:-2,depthWrite:false,
    vertexShader:`
      varying vec3 surfaceNormal;
      varying vec3 toEye;
      void main(){
        surfaceNormal=normalMatrix*normal;
        vec4 view=modelViewMatrix*vec4(position,1.);
        toEye=-view.xyz;
        gl_Position=projectionMatrix*view;
      }`,
    fragmentShader:`
      varying vec3 surfaceNormal;
      varying vec3 toEye;
      void main(){
        vec3 n=normalize(surfaceNormal),eye=normalize(toEye);
        vec3 key=normalize(vec3(-.8,.75,.44));
        float light=max(0.,dot(n,key));
        float fill=max(0.,dot(n,normalize(vec3(.6,.1,.55))));
        float sheen=pow(max(0.,dot(n,normalize(eye+key))),28.);
        float rim=pow(1.-max(0.,dot(n,eye)),3.);
        vec3 clay=vec3(.76,.47,.31)*(.16+.86*light)+vec3(.09,.095,.106)*fill;
        gl_FragColor=vec4(clay+vec3(.075*sheen+.085*rim),1.);
        #include <encodings_fragment>
      }`
  });
  const overlay=new THREE.Mesh(geometry,material);
  overlay.raycast=()=>{};overlay.matrixAutoUpdate=false;overlay.renderOrder=1;
  return overlay;
}
export function sculptureOf(mesh){
  const entry=active.get(mesh);
  return entry?.copy===mesh.geometry?entry:null;
}
export function vertexAt(g,k){return g.index?g.index.getX(k):k;}
function triangle(g,face){
  const read=k=>new V().fromBufferAttribute(g.attributes.position,vertexAt(g,3*face+k));
  return new THREE.Triangle(read(0),read(1),read(2));
}
function interpolate(t,w){
  return t.a.clone().multiplyScalar(w.x).addScaledVector(t.b,w.y).addScaledVector(t.c,w.z);
}
// Measure the grab along the surface, so the falloff follows a folded lip
// (e.g. a wing) without jumping the gap to a neighbouring part.
function grabDistances(face,center,metric,radius){
  const queue=face.slice(),distances=new Map(),edge=new V();
  for(const v of face)distances.set(v,edge.subVectors(v.position,center).multiply(metric).length());
  for(let i=0;i<queue.length;i++){
    const v=queue[i],distance=distances.get(v);
    if(distance>=radius)continue;
    for(const next of v.links){
      const d=distance+edge.subVectors(next.position,v.position).multiply(metric).length();
      if(d>=(distances.get(next)??radius))continue;
      distances.set(next,d);queue.push(next);
    }
  }
  return distances;
}
const hashCache=new WeakMap();
export function modelStamp(g){
  const p=g.attributes.position,index=g.index,old=hashCache.get(g);
  const version=p.data?.version??p.version;
  if(old&&old.p===p&&old.i===index&&old.v===version&&old.iv===index?.version)return old.hash;
  let hash=2166136261;
  const fold=x=>{hash=Math.imul(hash^x,16777619)>>>0;};
  for(let i=0;i<p.count;i++){
    fold(Math.round(p.getX(i)*1e6));fold(Math.round(p.getY(i)*1e6));fold(Math.round(p.getZ(i)*1e6));
  }
  if(index)for(let i=0;i<index.count;i++)fold(index.getX(i));
  hashCache.set(g,{p,i:index,v:version,iv:index?.version,hash});
  return hash;
}

// One reversible working geometry per object, even if other exhibits share
// the same asset. The scan, index order, UVs and its material stay intact.
export default class SculptMesh {
  constructor(mesh){
    const g=this.base=mesh.geometry;
    this.mesh=mesh;
    this.stamp=modelStamp(g);
    this.actions=[];this.version=0;
    this.build(g);
    active.set(mesh,this);
  }
  build(g,moved,parent){
    this.clearPrepared();
    const p=g.attributes.position,old=this.copy;
    if(this.rest&&this.rest!==this.base)this.rest.dispose();
    this.rest=g;this.parentFaces=parent;
    this.childrenByFace=new Map();
    if(parent)for(let i=0;i<parent.length;i++){
      const source=parent[i];
      if(!this.childrenByFace.has(source))this.childrenByFace.set(source,[]);
      this.childrenByFace.get(source).push(i);
    }
    this.copy=g.clone();
    const points=this.points=[],lookup=new Map(),ids=this.ids=new Uint32Array(p.count);
    const positions=new Float32Array(p.count*3);
    // Weld coincident vertices for motion only. UV and shading splits stay
    // separate on the render geometry.
    for(let i=0;i<p.count;i++){
      const rest=new V().fromBufferAttribute(p,i);
      rest.toArray(positions,3*i);
      const key=rest.x+','+rest.y+','+rest.z;
      let id=lookup.get(key);
      if(id===undefined){
        id=points.length;lookup.set(key,id);
        points.push({id,rest,position:rest.clone(),members:[],faces:[],links:new Set()});
      }
      ids[i]=id;points[id].members.push(i);
    }
    this.copy.setAttribute('position',new THREE.BufferAttribute(positions,3).setUsage(THREE.DynamicDrawUsage));
    const end=(g.index||p).count,faces=this.faces=[];
    for(let k=0;k+2<end;k+=3){
      const a=points[ids[vertexAt(g,k)]],b=points[ids[vertexAt(g,k+1)]],c=points[ids[vertexAt(g,k+2)]];
      const face=[a,b,c];faces.push(face);
      if(a===b||a===c||c===b)continue;
      for(const u of face){
        u.faces.push(face);
        for(const v of face)if(u!==v)u.links.add(v);
      }
    }
    const normals=new Float32Array(p.count*3);
    this.copy.setAttribute('normal',new THREE.BufferAttribute(normals,3).setUsage(THREE.DynamicDrawUsage));
    const n=g.attributes.normal;
    for(const v of points){
      v.restNormal=this.normal(v);
      for(const i of v.members)(n?new V().fromBufferAttribute(n,i):v.restNormal).toArray(normals,3*i);
    }
    this.restNormals=normals.slice();
    const tangent=g.attributes.tangent;
    if(tangent?.itemSize===4){
      this.restTangents=new Float32Array(p.count*4);
      for(let i=0;i<p.count;i++){
        new THREE.Vector4().fromBufferAttribute(tangent,i).toArray(this.restTangents,i*4);
      }
      this.copy.setAttribute('tangent',new THREE.BufferAttribute(this.restTangents.slice(),4).setUsage(THREE.DynamicDrawUsage));
    }
    this.changed=new Set();
    if(moved)for(const v of points){
      v.position.copy(moved[v.members[0]]);
      if(!v.position.equals(v.rest))this.changed.add(v);
    }
    this.mesh.geometry=this.copy;
    old?.dispose();
  }
  originalFace(face){return this.parentFaces?.[face]??face;}
  localFace(source,point){
    if(!this.parentFaces)return source;
    const closest=new V();
    let best=Infinity,result=-1;
    for(const face of this.childrenByFace.get(source)||[]){
      const d=triangle(this.rest,face).closestPointToPoint(point,closest).distanceToSquared(point);
      if(d<best){best=d;result=face;}
    }
    return result;
  }
  normal(vertex){
    const result=new V(),e=new V(),f=new V();
    for(const [a,b,c] of vertex.faces){
      result.add(e.subVectors(b.position,a.position).cross(f.subVectors(c.position,a.position)));
    }
    return result.normalize();
  }
  restPoint(face,point){
    const weights=triangle(this.copy,face).getBarycoord(point,new V());
    return interpolate(triangle(this.rest,face),weights);
  }
  // A grab always starts from the same state. Previewing the same pointer
  // displacement ten times must not pull the mesh ten times farther.
  rollback(){
    if(!this.preview)return;
    for(const [v,p] of this.preview){v.position.copy(p);this.changed.add(v);}
    this.preview=null;
  }
  clearPrepared(){
    this.prepared?.patch.result.dispose();
    this.prepared=null;
  }
  apply(stroke,index){
    // Reuse a validated subdivision only for this exact pending click,
    // with no intervening history, remote operation or geometry change.
    const prepared=this.prepared;
    this.prepared=null;
    const {scale,tool,strength,drag,model}=stroke.sculpt;
    const key=tool==='refine'&&JSON.stringify([stroke.strokeGroup,stroke.points[index],stroke.faces[index],stroke.width,scale,model]);
    if(prepared){
      if(!this.preview&&key===prepared.key&&this.version===prepared.version&&!this.changed.size){
        const {result,moved,parent}=prepared.patch;
        this.build(result,moved,parent);return true;
      }
      prepared.patch.result.dispose();
    }
    const anchor=new V().fromArray(stroke.points[index]);
    const id=this.localFace(stroke.faces[index],anchor),face=this.faces[id];
    if(model!==this.stamp||!face)return false;
    const rest=triangle(this.rest,id);
    rest.closestPointToPoint(anchor,anchor);
    const weights=rest.getBarycoord(anchor,new V());
    const [a,b,c]=face.map(v=>v.position);
    const center=interpolate({a,b,c},weights),metric=new V().fromArray(scale);
    const axis=new V().subVectors(b,a).multiply(metric).cross(new V().subVectors(c,a).multiply(metric)).normalize();
    if(!axis.lengthSq())return false;
    const radius=stroke.width/2;
    if(tool==='refine'){
      const patch=refinePatch(this,id,center,metric,radius);
      if(!patch)return false;
      if(this.preview){this.prepared={key,version:this.version,patch};return true;}
      this.build(patch.result,patch.moved,patch.parent);
      return true;
    }
    const grab=tool==='grab'&&grabDistances(face,center,metric,radius);
    const todo=grab?[...grab.keys()]:face.slice(),seen=new Set(todo),moves=new Map(),affected=new Set();
    // Traverse the connected patch from the actual hit face. The opposite
    // side of a thin shell, or another nearby part, must not be pulled along.
    for(let j=0;j<todo.length;j++){
      const v=todo[j],point=v.position;
      const distance=(grab?grab.get(v):new V().subVectors(point,center).multiply(metric).length())/radius;
      if(distance>=1)continue;
      const normal=!grab&&this.normal(v).divide(metric).normalize();
      const facing=grab?1:normal.dot(axis);
      if(facing<.04)continue;
      if(!grab)for(const next of v.links)if(!seen.has(next)){seen.add(next);todo.push(next);}
      const weight=strength*(1-distance*distance)**2*Math.min(1,facing*2);
      const delta=new V();
      if(tool==='smooth'){
        for(const other of v.links)delta.add(other.position);
        delta.divideScalar(v.links.size).sub(point).multiplyScalar(.64);
      }else if(tool==='restore')delta.subVectors(v.rest,point);
      else if(tool==='grab')delta.fromArray(drag).divide(metric);
      else delta.copy(normal.lerp(axis,.7).normalize()).multiplyScalar(radius*(tool==='carve'?-.14:.14)).divide(metric);
      delta.multiplyScalar(weight);
      if(delta.lengthSq()<1e-24)continue;
      moves.set(v,delta);
      for(const f of v.faces)affected.add(f);
    }
    if(!moves.size)return false;
    // Back off when a gesture would flip or collapse an adjacent triangle.
    const proposed=new THREE.Triangle(),before=new V(),after=new V(),edge=new V(),zero=new V();
    let fraction=1;
    for(const [i,j,k] of affected){
      before.subVectors(j.position,i.position).cross(edge.subVectors(k.position,i.position));
      const limit=before.lengthSq()*.18;
      if(!limit)continue;
      for(;;){
        proposed.a.copy(i.position).addScaledVector(moves.get(i)||zero,fraction);
        proposed.b.copy(j.position).addScaledVector(moves.get(j)||zero,fraction);
        proposed.c.copy(k.position).addScaledVector(moves.get(k)||zero,fraction);
        after.subVectors(proposed.b,proposed.a).cross(edge.subVectors(proposed.c,proposed.a));
        if(after.dot(before)>=limit)break;
        fraction*=.5;
        if(fraction<.001)return false;
      }
    }
    for(const [v,d] of moves){
      if(this.preview&&!this.preview.has(v))this.preview.set(v,v.position.clone());
      v.position.addScaledVector(d,fraction);
      this.changed.add(v);
    }
    return true;
  }
  flush(){
    if(!this.changed.size)return;
    const g=this.copy,{position,normal,tangent}=g.attributes,neighbours=new Set(this.changed);
    for(const v of this.changed){
      for(const i of v.members)position.setXYZ(i,v.position.x,v.position.y,v.position.z);
      for(const n of v.links)neighbours.add(n);
    }
    const rot=new THREE.Quaternion(),dir=new V();
    for(const v of neighbours){
      rot.setFromUnitVectors(v.restNormal,this.normal(v));
      for(const i of v.members){
        dir.fromArray(this.restNormals,3*i).applyQuaternion(rot);
        normal.setXYZ(i,dir.x,dir.y,dir.z);
        if(this.restTangents){
          dir.fromArray(this.restTangents,4*i).applyQuaternion(rot);
          tangent.setXYZ(i,dir.x,dir.y,dir.z);
        }
      }
    }
    this.changed.clear();this.version++;
    position.needsUpdate=normal.needsUpdate=true;
    if(this.restTangents)tangent.needsUpdate=true;
    g.computeBoundingBox();g.computeBoundingSphere();
    refitGeometryTree(g);
  }
  sync(actions){
    if(this.preview)return;
    if(this.actions.some((s,i)=>s.id!==actions[i]?.id)){
      if(this.parentFaces)this.build(this.base);
      else for(const v of this.points)if(!v.position.equals(v.rest)){v.position.copy(v.rest);this.changed.add(v);}
      this.actions=[];
    }
    for(let j=this.actions.length;j<actions.length;j++){
      const s=actions[j];
      for(let i=0;i<s.points.length;i++)this.apply(s,i);
    }
    this.actions=actions;
    this.flush();
  }
  dispose(){
    this.clearPrepared();
    if(this.mesh.geometry===this.copy)this.mesh.geometry=this.base;
    if(this.rest!==this.base)this.rest.dispose();
    active.delete(this.mesh);this.copy.dispose();
  }
}
