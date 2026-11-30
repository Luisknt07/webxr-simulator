'use strict';
// Recover exact closed boxes from baked box batches. A hollow assembly must
// retain its separate walls instead of becoming one solid aggregate AABB.
module.exports=function boxes(T,geometry){
 const p=geometry.attributes&&geometry.attributes.position,index=geometry.index,count=index?index.count:p&&p.count;
 if(!p||!count||count%36||count/36>64)return null;
 const result=[],point=new T.Vector3(),triangle=new T.Triangle(),at=(i,out)=>out.fromBufferAttribute(p,index?index.getX(i):i);
 for(let start=0;start<count;start+=36){
  const box=new T.Box3();for(let i=start;i<start+36;i++)box.expandByPoint(at(i,point));
  const size=box.getSize(new T.Vector3()),areas=[0,0,0,0,0,0],faces=[0,0,0,0,0,0];if(Math.min(size.x,size.y,size.z)<1e-6)return null;
  for(let i=start;i<start+36;i+=3){
   at(i,triangle.a);at(i+1,triangle.b);at(i+2,triangle.c);let face=-1;
   for(let axis=0;axis<3&&face<0;axis++)for(let side=0;side<2;side++){
    const value=(side?box.max:box.min).getComponent(axis);
    if([triangle.a,triangle.b,triangle.c].every(v=>Math.abs(v.getComponent(axis)-value)<1e-6)){face=axis*2+side;break;}
   }
   if(face<0)return null;faces[face]++;areas[face]+=triangle.getArea();
  }
  for(let face=0;face<6;face++){const axis=Math.floor(face/2),area=size.getComponent((axis+1)%3)*size.getComponent((axis+2)%3);if(faces[face]!==2||Math.abs(areas[face]-area)>Math.max(1e-7,area*1e-5))return null;}
  result.push(box);
 }
 return result;
};
