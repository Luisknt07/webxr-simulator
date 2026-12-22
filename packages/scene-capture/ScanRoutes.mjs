import {compose,linkSurfaces} from './ScanStructure.mjs';

// Revisit older, unedited depth windows only on an explicit retry.
export const depthVersion=4;

// A window is identified by its ordered references, never by array offsets.
// Inserting a missing view invalidates only the windows crossing that view.
export function windows(shots){
  return shots.slice(2).map((_,i)=>shots.slice(i,i+3).join(':'));
}

// Only the two windows that end at the current capture position matter
// for the shutter. Old gaps elsewhere must never block a new section.
export function sweepHealth(shots,results,end=shots.length){
  if(end<4)return {};
  const pair=windows(shots.slice(end-4,end));
  const [a,b]=pair.map(k=>results.get(k));
  if(!a&&!b)return {waiting:true};
  return a?.error&&b?.error?{lost:pair[1]}:{};
}

export function packWindow({points,...info}){
  const positions=new Float32Array(points.length*3),rgb=new Uint8Array(positions.length);
  for(let i=0;i<points.length;i++){
    const p=points[i];
    positions.set([p.x,p.y,p.z],3*i);rgb.set([p.r,p.g,p.b],3*i);
  }
  const part={...info,positions,rgb,count:points.length};
  const {width:w,height:h,spacing}=info;
  if(!spacing||points.length>65535)return part;
  // The lateral estimator samples from pixel 5. Retain its calibrated
  // pixel centres and form faces only between measured grid neighbours.
  const focal=Math.max(w,h),cols=Math.ceil((w-10)/spacing),rows=Math.ceil((h-10)/spacing);
  const ids=new Int32Array(cols*rows).fill(-1),uv=new Float32Array(2*points.length);
  for(const [i,p] of points.entries()){
    const u=Math.round(w/2-focal*p.x/p.z),v=Math.round(h/2+focal*p.y/p.z);
    ids[(u-5)/spacing+(v-5)/spacing*cols]=i;
    uv[i*2]=(u+.5)/w;uv[i*2+1]=(v+.5)/h;
  }
  const faces=[];
  function face(a,b,c){
    if(a<0||b<0||c<0)return;
    const x=-points[a].z,y=-points[b].z,z=-points[c].z;
    if(Math.max(x,y,z)<1.1*Math.min(x,y,z))faces.push(a,b,c);
  }
  for(let v=1;v<rows;v++)for(let u=1;u<cols;u++){
    const k=u+v*cols,a=ids[k-cols-1],b=ids[k-cols],c=ids[k-1],d=ids[k];
    if(b<0||c<0){face(a,c,d);face(a,d,b);}
    else{face(a,c,b);face(b,c,d);}
  }
  return {...part,focal,cols,rows,lateral:true,uv,observed:new Uint8Array(points.length).fill(1),triangles:Uint16Array.from(faces)};
}

// Neighbouring windows see a common baseline in opposing directions.
// Check the proposed relative scale against depth in the overlapping image.
// Never concatenate unrelated coordinate systems to fill a gap.
export function registration(a,b){
  if(a.width!==b.width||a.height!==b.height)return;
  const u=a.after,v=b.before,la=Math.hypot(u.x,u.y),lb=Math.hypot(v.x,v.y);
  const scale=la/lb;
  if(!(scale>.3&&scale<3.3)||u.x*v.x+u.y*v.y>-.92*la*lb)return;
  const focal=Math.max(a.width,a.height),w=Math.ceil(a.width/6),h=Math.ceil(a.height/6);
  const grid=new Float32Array(w*h);
  function cell(x,y,z){
    const i=Math.floor((a.width/2-x*focal/z)/6),j=Math.floor((a.height/2+y*focal/z)/6);
    return i>=0&&i<w&&j>=0&&j<h?i+j*w:-1;
  }
  const p=a.positions,q=b.positions;
  for(let i=0;i<3*(a.patch?.count??a.count);i+=3){
    const index=cell(p[i]-u.x,p[i+1]-u.y,p[i+2]);
    if(index>=0)grid[index]=p[i+2];
  }
  let seen=0;
  const matched=new Set(),ratios=[];
  for(let i=0;i<3*(b.patch?.count??b.count);i+=3){
    const index=cell(q[i],q[i+1],q[i+2]);
    if(!grid[index])continue;
    seen++;
    const ratio=grid[index]/q[i+2];
    if(Math.abs(ratio/scale-1)<.19){matched.add(index);ratios.push(ratio);}
  }
  if(matched.size<12||ratios.length<.46*seen)return;
  return ratios.sort((a,b)=>a-b)[ratios.length>>1];
}

const links=new WeakMap();
export function routeProgress(shots,results){
  const keys=windows(shots),groups=[],issues=[],covered=new Set();
  let pending=0,previous,group;
  for(const [index,key] of keys.entries()){
    const part=results.get(key);
    if(!part?.count){
      if(!part)pending++;
      else if(part.odd!=null){
        const suspect=index+part.odd;
        if(!issues.some(i=>i.suspect===suspect))issues.push({index,suspect,message:part.error});
      }else issues.push({index,message:part.error||'Añade una vista intermedia.'});
      previous=null;
      continue;
    }
    // The links are derived from immutable windows. Cache them for the
    // session so a long sweep only registers the latest pair.
    let transform={x:0,y:0,scale:1};
    if(previous){
      const prev=previous.part;
      if(links.get(part)?.previous!==prev){
        const pose=prev.afterPose&&part.grid?linkSurfaces(prev,part,prev.afterPose):null;
        const scale=!prev.afterPose&&!part.afterPose?registration(prev,part):null;
        links.set(part,{previous:prev,pose,scale});
      }
      const {scale:factor,pose}=links.get(part);
      if(pose){
        const joint=previous.transform.basis?compose(previous.transform,pose):pose;
        const [x,y,z]=joint.offset;
        transform={...joint,x,y,z};
      }else if(factor){
        const {x,y,scale}=previous.transform;
        transform={x:x+prev.after.x*scale,y:y+prev.after.y*scale,scale:scale*factor};
      }else{
        issues.push({index,message:'Falta enlazar estos puntos de vista. Repite el paso intermedio.'});
        previous=null;
      }
    }
    if(!previous){
      group={first:index,parts:[],count:0};
      groups.push(group);
    }
    group.last=index+2;
    group.parts.push({part,transform,index});
    group.count+=part.count;
    for(let j=index;j<=index+2;j++)covered.add(j);
    previous=group.parts.at(-1);
  }
  return {groups,issues,pending,covered,windows:keys.length,
    ready:shots.length>=3&&!pending&&!issues.length&&groups.length===1};
}

// Transform camera centres and surface vertices into their group's frame.
function world({x,y,z=0,scale,basis},u,v,w){
  if(!basis)return {x:x+u*scale,y:y+v*scale,z:z+w*scale};
  const axis=i=>scale*(basis[i][0]*u+basis[i][1]*v+basis[i][2]*w);
  return {x:x+axis(0),y:y+axis(1),z:z+axis(2)};
}

export function cameraTrack(group){
  const path=group.parts.map(({transform})=>world(transform,0,0,0));
  function endpoint({part,transform},side){
    const {x,y,z=0}=part[side];
    return world(transform,x,y,z);
  }
  path.unshift(endpoint(group.parts[0],'before'));
  path.push(endpoint(group.parts.at(-1),'after'));
  return path;
}

// Uniformly subsample for display only. The PLY writer receives all points.
export function* worldPoints(group,limit=Infinity){
  const stride=Math.max(1,Math.ceil(group.count/limit));
  for(const {part,transform} of group.parts){
    const p=part.positions,c=part.rgb;
    for(let i=0;i<p.length;i+=3*stride)
      yield {...world(transform,p[i],p[i+1],p[i+2]),r:c[i],g:c[i+1],b:c[i+2]};
  }
}

export function coverageHint(tiles){
  if(!tiles)return '';
  const weak=[];
  for(let row=0;row<2;row++)for(let col=0;col<3;col++){
    const i=row*12+col*2;
    const cells=[tiles[i],tiles[i+1],tiles[i+6],tiles[i+7]];
    weak.push({n:cells.reduce((s,v)=>s+v,0),name:['arriba a la izquierda','arriba en el centro','arriba a la derecha',
      'abajo a la izquierda','abajo en el centro','abajo a la derecha'][row*3+col]});
  }
  const worst=weak.sort((a,b)=>a.n-b.n)[0];
  return worst.n<Math.max(12,weak[3].n*.18)?'Pocos puntos '+worst.name+'. Prueba otro ángulo.':'';
}
