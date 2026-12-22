// A bounded point map shared by two independent acquisition paths. Never
// combine different XR reference spaces or unrelated photographic groups.
export class PointMap {
  constructor(cell=.006,limit=220000){
    this.cell=cell;this.limit=limit;this.size=0;this.frames=0;
    this.lookup=new Map();
    this.positions=new Float32Array(3*limit);
    this.rgb=new Uint8Array(3*limit);
    this.weights=new Uint8Array(limit);
    this.stamp=new Uint32Array(limit);
  }
  add(x,y,z,r,g,b){
    const a=Math.round(x/this.cell),u=Math.round(y/this.cell),v=Math.round(z/this.cell);
    if(!(Math.max(Math.abs(a),Math.abs(u),Math.abs(v))<65536))return;
    const key=(a*131072+u)*131072+v;
    let i=this.lookup.get(key);
    if(i===undefined){
      if(this.size>=this.limit)return;
      i=this.size++;this.lookup.set(key,i);
    }else if(this.stamp[i]===this.frames)return;
    this.stamp[i]=this.frames;
    const w=Math.min(this.weights[i],12),k=i*3;
    const p=this.positions,c=this.rgb;
    p[k]=(p[k]*w+x)/(w+1);p[k+1]=(p[k+1]*w+y)/(w+1);p[k+2]=(p[k+2]*w+z)/(w+1);
    c[k]=Math.round((c[k]*w+r)/(w+1));c[k+1]=Math.round((c[k+1]*w+g)/(w+1));c[k+2]=Math.round((c[k+2]*w+b)/(w+1));
    this.weights[i]=w+1;
  }
  snapshot(){
    return {count:this.size,frames:this.frames,positions:this.positions.slice(0,this.size*3),rgb:this.rgb.slice(0,this.size*3)};
  }
}

// A rejected depth layer remains inspectable in the camera mesh view.
// Use the same sources for the miniature, 3D scene, PLY and Studio.
export function fusionSources(group,fused){
  const deferred=fused?.[0]?.deferred;
  return deferred?.length?group.filter(m=>!deferred.some(d=>d.index===m.index)):group;
}

// Full-pass vertices already share one coordinate frame. Never transform
// them a second time when exporting or returning to the camera preview.
export function reconstructedGroup(meshes){
  const transform={x:0,y:0,scale:1};
  return {reconstructed:true,parts:meshes.map(part=>({part,transform}))};
}

// Cache the accumulated map until a changed reference invalidates its prefix.
export class PhotoMap {
  constructor(){this.parts=[];}
  sync(group){
    if(!group){this.parts=[];this.map=null;return;}
    const parts=group.parts;
    const complete=!!group.reconstructed;
    if(!this.map||complete!==this.complete||complete&&parts.length!==this.parts.length||
      this.parts.some((p,i)=>p!==parts[i]?.part)){
      this.complete=complete;
      const dense=parts.some(({part})=>part.refined);
      // A detailed pass must not silently lose the final cameras when the
      // fast preview's point limit is reached. Bound allocation by input.
      const limit=complete?parts.reduce((sum,{part})=>sum+part.positions.length/3,0):220000;
      this.map=new PointMap(dense ? .0027:.0045,limit);
      this.map.refined=dense;
      this.parts=[];
    }
    const m=this.map;
    for(let j=this.parts.length;j<parts.length;j++){
      const {part,transform}=parts[j];
      const {positions:p,rgb:c,observed}=part;
      const {x,y,z=0,basis:R,scale:s}=transform;
      this.parts.push(part);m.frames++;
      for(let k=0;k<p.length;k+=3){
        // Do not export points created solely to span a textureless area.
        if(observed&&!observed[k/3])continue;
        const a=p[k]*s,b=p[k+1]*s,d=p[k+2]*s;
        if(!R)m.add(x+a,y+b,z+d,c[k],c[k+1],c[k+2]);
        else m.add(x+R[0][0]*a+R[0][1]*b+R[0][2]*d,
          y+R[1][0]*a+R[1][1]*b+R[1][2]*d,
          z+R[2][0]*a+R[2][1]*b+R[2][2]*d,c[k],c[k+1],c[k+2]);
      }
    }
    // Registered surfaces arrive together. Their hash table is unnecessary
    // once the bounded typed arrays are ready for the camera, PLY and Studio.
    if(complete)m.lookup.clear();
    return m;
  }
}

// Samples are optical-axis distances at normalized view coordinates, with
// the origin in the top left. XRCPUDepthInformation handles the sensor UV
// transform, format and unit conversion inside getDepthInMeters().
// Change one step at a time. The dead band avoids oscillating between
// two resolutions on devices near their processing budget.
export function depthBudget(side,ms){
  return ms>14?Math.max(96,side-24):ms<6?Math.min(216,side+24):side;
}

export function readDepth(info,projection,pose,aspect,side=144){
  const width=Math.max(4,Math.round(side*Math.min(1,aspect)));
  const height=Math.max(4,Math.round(side*Math.min(1,1/aspect)));
  const depth=new Float32Array(width*height);
  for(let y=0;y<height;y++)for(let x=0;x<width;x++){
    const z=info.getDepthInMeters((x+.5)/width,(y+.5)/height);
    if(z>.18&&z<12)depth[x+y*width]=z;
  }
  return {width,height,depth,projection:Array.from(projection),pose:Array.from(pose)};
}

// Refine distance along the current ray. The previous measurement is
// expressed in the previous camera's axial depth, not the current one.
function depthScale(last,X,Y,Z,eyeDepth){
  const {pose:m,projection:p,width:w,height:h,depth}=last;
  const x=X-m[12],y=Y-m[13],z=Z-m[14];
  const d=-(x*m[8]+y*m[9]+z*m[10]);
  if(d<=.18)return false;
  const u=.5*(1-p[8]+p[0]*(x*m[0]+y*m[1]+z*m[2])/d);
  const v=.5*(1+p[9]-p[5]*(x*m[4]+y*m[5]+z*m[6])/d);
  if(!(u>=0&&v>=0&&u<1&&v<1))return false;
  const px=u*w-.5,py=v*h-.5,i=Math.floor(px),j=Math.floor(py);
  const prior=depth[Math.floor(u*w)+Math.floor(v*h)*w],tolerance=.014+.019*d;
  if(!(prior>0&&Math.abs(prior-d)<tolerance))return false;
  // A nearest neighbour can validate an edge, but it cannot smooth across it.
  if(i<0||i+1>=w||j<0||j+1>=h||d-eyeDepth<.15)return 1;
  const k=j*w+i,a=depth[k],b=depth[k+1],c=depth[k+w],e=depth[k+w+1];
  if(Math.min(a,b,c,e)<=0||Math.max(a,b,c,e)-Math.min(a,b,c,e)>tolerance)return 1;
  const x1=px-i,y1=py-j;
  const residual=(1-y1)*(a+x1*(b-a))+y1*(c+x1*(e-c))-d;
  if(Math.abs(residual)>=tolerance)return 1;
  const weight=.5*(1-(residual/tolerance)**2);
  return 1+weight*residual/(d-eyeDepth);
}

const distanceTo=(m,p)=>Math.hypot(m[12]-p[12],m[13]-p[13],m[14]-p[14]);
const facingOf=(m,p)=>m[8]*p[8]+m[9]*p[9]+m[10]*p[10];

function compareDepth(frame,last,scratch,agreement){
  const {width:w,height:h,projection:p,pose:m,depth}=frame;
  let n=0,valid=0;
  const prev=last.pose;
  const eyeDepth=(prev[12]-m[12])*prev[8]+(prev[13]-m[13])*prev[9]+(prev[14]-m[14])*prev[10];
  for(let y=1;y<h-1;y++)for(let x=1;x<w-1;x++){
    const k=y*w+x,d=depth[k],threshold=.022+.028*d;
    if(!d||Math.max(Math.abs(depth[k-1]-d),Math.abs(depth[k+1]-d),
      Math.abs(depth[k-w]-d),Math.abs(depth[k+w]-d))>threshold)continue;
    valid++;
    const a=((x+.5)*2/w-1+p[8])*d/p[0],b=(1-(y+.5)*2/h+p[9])*d/p[5];
    const X=m[0]*a+m[4]*b-m[8]*d+m[12];
    const Y=m[1]*a+m[5]*b-m[9]*d+m[13];
    const Z=m[2]*a+m[6]*b-m[10]*d+m[14];
    const scale=depthScale(last,X,Y,Z,eyeDepth);
    if(!scale)continue;
    scratch[n++]=m[12]+scale*(X-m[12]);scratch[n++]=m[13]+scale*(Y-m[13]);
    scratch[n++]=m[14]+scale*(Z-m[14]);scratch[n++]=k;
  }
  return n/4>=Math.max(18,valid*agreement)?n:0;
}

// Every accepted depth sample must agree with a second exposure in the
// same tracked space. Skip discontinuities to avoid trailing double edges.
export class DepthMap extends PointMap {
  constructor(){super(.014,360000);this.colored=false;this.views=[];}
  snapshot(){return {...super.snapshot(),views:this.views.slice()};}
  integrate(frame,color){
    const {width:w,height:h,pose:m,depth}=frame;
    const last=this.last;
    if(!last){this.last=frame;return {warming:true};}
    const shift=distanceTo(m,last.pose),facing=facingOf(m,last.pose);
    if(shift<.009&&facing>.9999&&this.frames>0){this.pending=null;return {stationary:true};}
    if(!this.scratch||this.scratch.length<w*h*4)this.scratch=new Float32Array(w*h*4);
    const scratch=this.scratch;
    let n=shift<=.65&&facing>=.79?compareDepth(frame,last,scratch,.25):0;
    if(!n){
      // A corner can put the entire last surface out of view. Within the
      // same tracked XR space, require three consistent readings of the new
      // area before accepting it. A depth jump at a fixed pose is not a turn.
      if(!this.frames){this.last=frame;return {lost:true};}
      if(shift<.3&&facing>.94){this.pending=null;return {lost:true};}
      const probe=this.pending;
      if(probe&&distanceTo(m,probe.frame.pose)<.3&&facingOf(m,probe.frame.pose)>.94)
        n=compareDepth(frame,probe.frame,scratch,.55);
      if(!n||!probe?.confirmed){
        this.pending={frame,confirmed:n>0};
        return {lost:true,checking:true};
      }
    }
    this.pending=null;
    this.frames++;
    const initial=this.size;
    for(let i=0;i<n;i+=4){
      const k=scratch[i+3],d=depth[k],f=Math.min(1,d/6);
      this.add(scratch[i],scratch[i+1],scratch[i+2],
        color?color[k*4]:75+95*f,color?color[k*4+1]:230-75*f,color?color[k*4+2]:185+65*f);
    }
    const view={eye:m.slice(12,15),forward:m.slice(8,11).map(x=>-x),index:this.frames-1};
    const prior=this.views.at(-1);
    if(!prior||Math.hypot(...view.eye.map((x,i)=>x-prior.eye[i]))>.22||
      view.forward.reduce((dot,x,i)=>dot+x*prior.forward[i],0)<.975){
      if(this.views.length===48)this.views=this.views.filter((_,i)=>i%2===0);
      this.views.push(view);
    }
    if(color)this.colored=true;
    this.last=frame;
    return {accepted:n/4,added:this.size-initial};
  }
}

export function* cloudPoints({positions:p,rgb:c,size,count},limit=Infinity){
  const stride=3*Math.max(1,Math.ceil((size??count)/limit));
  for(let k=0;k<(size??count)*3;k+=stride)yield {x:p[k],y:p[k+1],z:p[k+2],r:c[k],g:c[k+1],b:c[k+2]};
}
