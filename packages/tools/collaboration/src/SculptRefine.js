import * as THREE from 'three';

// Refine one connected patch. Mark edges on the welded surface but create
// midpoints per render edge, so UV islands and hard normals stay separate.
// Split neighbouring faces along every marked edge (no T-junctions).
const edge=(a,b)=>a<b?a+':'+b:b+':'+a;
export function refinePatch(edit,seed,center,scale,radius){
  const {rest:g,ids,points,faces}=edit;
  const end=(g.index||g.attributes.position).count,group=g.groups[0];
  if(faces.length>=160000||ids.length>=240000||end%3||g.groups.length>1||
    group&&(group.start||group.count!==end)||g.drawRange.start||g.drawRange.count<end||
    Object.values(g.attributes).some(a=>a.itemSize>4||a.count!==ids.length||a.isInstancedBufferAttribute))return;
  const corners=g.index?.array,at=k=>corners?corners[k]:k;
  const marks=new Set(),seen=new Set([faces[seed]]),queue=[faces[seed]];
  const delta=new THREE.Vector3(),minSq=.0008**2;
  for(let i=0;i<queue.length;i++){
    const face=queue[i];
    for(let j=0;j<3;j++){
      const v=face[j],next=face[(j+1)%3];
      const distance=delta.subVectors(v.position,center).multiply(scale).lengthSq();
      if(distance<=radius*radius){
        for(const neighbor of v.faces)if(!seen.has(neighbor)){seen.add(neighbor);queue.push(neighbor);}
      }
      if(delta.subVectors(v.position,next.position).multiply(scale).lengthSq()>minSq)
        marks.add(edge(v.id,next.id));
    }
    if(marks.size>12000)return;
  }
  if(!marks.size)return;
  const pairs=[],lookup=new Map(),index=[],parent=[],count=ids.length;
  const mid=(a,b)=>{
    if(!marks.has(edge(ids[a],ids[b])))return -1;
    const key=edge(a,b);
    if(!lookup.has(key)){lookup.set(key,count+pairs.length);pairs.push([a,b]);}
    return lookup.get(key);
  };
  for(let i=0;i<faces.length;i++){
    const a=at(i*3),b=at(i*3+1),c=at(i*3+2);
    const ab=mid(a,b),bc=mid(b,c),ca=mid(c,a);
    if(ab===-1&&bc===-1&&ca===-1)index.push(a,b,c);
    else if(ab!==-1&&bc!==-1&&ca!==-1)
      index.push(a,ab,ca,ab,b,bc,ca,bc,c,ab,bc,ca);
    else{
      // Rotate without reversing the winding. The first edge is split,
      // the last is not. The middle edge may also be split.
      const [u,v,w,m,n]=ab!==-1&&ca===-1?[a,b,c,ab,bc]:
        bc!==-1&&ab===-1?[b,c,a,bc,ca]:[c,a,b,ca,ab];
      index.push(u,m,w);
      if(n===-1)index.push(m,v,w);
      else index.push(m,v,n,m,n,w);
    }
    while(parent.length<index.length/3)parent.push(edit.originalFace(i));
  }
  // Deterministic working-set budget, independent of the device that
  // replays the copy. Existing shapes remain editable at the limit.
  if(!pairs.length||index.length>3*160000||count+pairs.length>240000)return;
  const result=new THREE.BufferGeometry();
  result.setIndex(index);
  if(group)result.addGroup(0,index.length,group.materialIndex);
  for(const [name,attr] of Object.entries(g.attributes)){
    const n=attr.itemSize,source=attr.isInterleavedBufferAttribute?attr.data:attr;
    const data=new source.array.constructor((count+pairs.length)*n);
    for(let i=0;i<count;i++)for(let k=0;k<n;k++)
      data[i*n+k]=source.array[i*(source.stride||n)+(attr.offset||0)+k];
    for(let i=0;i<pairs.length;i++){
      const [a,b]=pairs[i],start=(count+i)*n;
      for(let k=0;k<n;k++)data[start+k]=name==='tangent'&&k===3?data[a*n+k]:(data[a*n+k]+data[b*n+k])*.5;
      if((name==='normal'||name==='tangent')&&data instanceof Float32Array)
        delta.fromArray(data,start).normalize().toArray(data,start);
    }
    result.setAttribute(name,new THREE.BufferAttribute(data,n,attr.normalized));
  }
  const moved=Array.from(ids,id=>points[id].position);
  for(const [a,b] of pairs)moved.push(moved[a].clone().lerp(moved[b],.5));
  return {result,moved,parent};
}
