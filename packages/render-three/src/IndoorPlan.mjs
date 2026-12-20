// One horizontal storey in the same normalized frame as the camera. No
// triangles or pixels from the decorative GLB are used for navigation.
const inside=(b,x,y,z)=>x>=b[0]&&x<=b[3]&&y>=b[1]&&y<=b[4]&&z>=b[2]&&z<=b[5];
const distance=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z);
const FREE=1,WALL=2,EDGE=3;

function floorLevel(tiles,vertical,bounds,scale,cuts){
  // Look for the strongest horizontal band in the lower half. The author
  // can override it for split levels, mezzanines and partial captures.
  const axis=vertical?2:1,low=bounds[axis],high=(low+bounds[axis+3])/2;
  const bins=new Map();
  let peak=0,best;
  for(const {points} of tiles.values()){
    for(let i=axis;i<points.length;i+=3){
      const h=points[i];
      if(h<low||h>high||!inside(bounds,points[i-axis],points[i-axis+1],points[i-axis+2]))continue;
      if(cuts.length&&cuts.some(v=>inside(v,points[i-axis],points[i-axis+1],points[i-axis+2])))continue;
      const key=Math.round((h-low)*scale/.04);
      const bin=bins.get(key)||{total:0,count:0};
      bin.total+=h;bin.count++;bins.set(key,bin);
      if(bin.count>peak){peak=bin.count;best=bin;}
    }
  }
  return best?best.total/best.count:low;
}

// Smooth floors in learned captures often have large, sparse splats.
// Bridge short gaps only when independent samples bracket the cell.
// Never propagate a filled cell or look through an obstacle or a cut.
function bracketFloor(grid,hits,width,height,radius,cuts,plan,vertical,ground){
  const steps=[1,width,width-1,width+1];
  for(let j=0;j<grid.length;j++){
    if(hits[j]||grid[j]===WALL)continue;
    const col=j%width,row=Math.floor(j/width);
    if(col<radius||row<radius||col+radius>=width||row+radius>=height)continue;
    if(cuts.length){
      const {x,z}=plan.point(j);
      if(cuts.some(b=>vertical?inside(b,x,-z,ground):inside(b,x,ground,z)))continue;
    }
    let support=0;
    for(const dir of steps){
      let left=0,right=0;
      for(let i=1;i<=radius;i++){
        if(!left)left=grid[j-i*dir]===WALL?-1:hits[j-i*dir]?i:0;
        if(!right)right=grid[j+i*dir]===WALL?-1:hits[j+i*dir]?i:0;
      }
      if(left>0&&right>0&&left+right<=radius+2)support++;
    }
    if(support)grid[j]=FREE;
  }
}

export class IndoorPlan {
  constructor(meta,contacts,settings,clearance=.26){
    const {vertical,tiles,scale,bounds,cuts,boxes,enabled}=contacts;
    this.gaussian=!!meta.gaussian;
    const {floor,eye}=settings.indoor;
    const axis=vertical?2:1;
    const ground=floor===undefined?floorLevel(tiles,vertical,bounds,scale,cuts):(floor-meta.center[axis])/meta.span;
    this.floor=ground*meta.span+meta.center[axis];
    this.eye=ground+eye/scale;this.scale=scale;
    const w=meta.extent[0],h=meta.extent[vertical?1:2];
    const cell=this.cell=Math.max(.10/scale,Math.max(w,h)/640);
    this.x0=-w*.5-cell;this.z0=-h*.5-cell;
    const nx=this.width=Math.ceil(w/cell)+3,nz=this.height=Math.ceil(h/cell)+3;
    const grid=this.grid=new Uint8Array(nx*nz),hits=new Uint8Array(grid.length);
    const stride=cell*scale,head=Math.max(1.82,eye+.16);
    for(const {points} of tiles.values()){
      for(let i=0;i<points.length;i+=3){
        const x=points[i],a=points[i+1],b=points[i+2];
        const dy=((vertical?b:a)-ground)*scale;
        if(dy<-.085||dy>head||!inside(bounds,x,a,b))continue;
        if(cuts.length&&cuts.some(v=>inside(v,x,a,b)))continue;
        const j=this.index(x,vertical?-a:b);
        if(dy<=.085)hits[j]=1;
        else if(enabled&&dy>.145)grid[j]=WALL;
      }
    }
    if(enabled)for(const [x,y,z,u,v,t] of boxes){
      if(v<ground+.02/scale||y>ground+head/scale)continue;
      const left=Math.floor((x-this.x0)/cell),right=Math.floor((u-this.x0)/cell);
      for(let r=Math.floor((z-this.z0)/cell);r<=Math.floor((t-this.z0)/cell);r++){
        grid.fill(WALL,r*nx+left,r*nx+right+1);
      }
    }
    // Patch isolated sample gaps only. Unknown space outside a scan cannot
    // become a shortcut. The clearance ring is independent of floor support.
    for(let j=nx+1;j<grid.length-nx-1;j++){
      if(grid[j]===WALL)continue;
      if(hits[j]||hits[j-1]+hits[j+1]+hits[j-nx]+hits[j+nx]>=3)grid[j]=FREE;
    }
    if(this.gaussian&&stride<=.13)bracketFloor(grid,hits,nx,nz,Math.floor(.45/stride),cuts,this,vertical,ground);
    this.setClearance(clearance);
  }
  setClearance(metres){
    if(this.clearance===metres)return;
    const {grid,width:nx}=this;
    if(this.clearance)for(let j=0;j<grid.length;j++)if(grid[j]===EDGE)grid[j]=FREE;
    this.clearance=metres;
    const radius=metres/(this.cell*this.scale)+.55,reach=Math.floor(radius);
    for(let j=0;j<grid.length;j++)if(grid[j]===WALL){
      for(let y=-reach;y<=reach;y++)for(let x=-reach;x<=reach;x++){
        if(x*x+y*y>radius*radius||j%nx+x<0||j%nx+x>=nx)continue;
        const k=j+y*nx+x;
        if(grid[k]===FREE)grid[k]=EDGE;
      }
    }
  }
  // Sparse remote splats may be tens of metres beyond the building.
  // Frame the walkable component and the authored stops, not the sky.
  mapArea(views){
    const width=this.width,height=this.height;
    const full={width,height,x:0,z:0};
    if(!this.gaussian||!views.length)return full;
    const start=views.find(v=>v.walkStart)||views[0];
    const p=this.snap(start.pos[0],start.pos[2],.48);
    if(!p)return full;
    let x=width,z=height,right=0,bottom=0;
    const include=j=>{
      if(j<0)return;
      const u=j%width,v=Math.floor(j/width);
      x=Math.min(x,u);z=Math.min(z,v);right=Math.max(right,u);bottom=Math.max(bottom,v);
    };
    const visited=new Uint8Array(this.grid.length),queue=[this.index(p.x,p.z)];
    visited[queue[0]]=1;
    for(let i=0;i<queue.length;i++){
      const j=queue[i];include(j);
      for(const k of [j-1,j+1,j-width,j+width]){
        if(!visited[k]&&this.grid[k]===FREE){queue.push(k);visited[k]=1;}
      }
    }
    for(const v of views)include(this.index(v.pos[0],v.pos[2]));
    const pad=Math.ceil(1.4/(this.cell*this.scale));
    x=Math.max(0,x-pad);z=Math.max(0,z-pad);
    return {x,z,width:Math.min(width,right+pad+1)-x,height:Math.min(height,bottom+pad+1)-z};
  }
  index(x,z){
    const i=Math.floor((x-this.x0)/this.cell),k=Math.floor((z-this.z0)/this.cell);
    return i>=0&&i<this.width&&k>=0&&k<this.height?i+k*this.width:-1;
  }
  point(j){
    return {x:this.x0+(j%this.width+.5)*this.cell,y:this.eye,z:this.z0+(Math.floor(j/this.width)+.5)*this.cell};
  }
  snap(x,z,meters=.35){
    if(this.grid[this.index(x,z)]===FREE)return {x,y:this.eye,z};
    let best,limit=meters/this.scale;
    const r=Math.min(Math.ceil(limit/this.cell),Math.max(this.width,this.height));
    const col=Math.floor((x-this.x0)/this.cell),row=Math.floor((z-this.z0)/this.cell);
    for(let j=Math.max(0,row-r);j<=Math.min(this.height-1,row+r);j++){
      for(let i=Math.max(0,col-r);i<=Math.min(this.width-1,col+r);i++){
        const k=i+j*this.width;
        if(this.grid[k]!==FREE)continue;
        const p=this.point(k),d=Math.hypot(x-p.x,z-p.z);
        if(d<=limit){limit=d;best=p;}
      }
    }
    return best;
  }
  clear(a,b,sight=false){
    // Traverse every crossed cell, including both sides of diagonal corners.
    const nx=this.width,grid=this.grid,step=this.cell;
    // The camera can see across a furniture clearance margin even when
    // the walking capsule needs to go around it. Walls still occlude.
    const pass=k=>grid[k]===FREE||sight&&grid[k]===EDGE;
    let j=this.index(a.x,a.z);
    const end=this.index(b.x,b.z);
    if(!pass(j)||!pass(end))return false;
    const dx=b.x-a.x,dz=b.z-a.z,sx=Math.sign(dx),sz=Math.sign(dz);
    let tx=dx?(this.x0+(j%nx+(dx>0?1:0))*step-a.x)/dx:Infinity;
    let tz=dz?(this.z0+(Math.floor(j/nx)+(dz>0?1:0))*step-a.z)/dz:Infinity;
    for(let n=0;j!==end&&n<nx+this.height;n++){
      if(Math.abs(tx-tz)<1e-8){
        if(!pass(j+sx)||!pass(j+sz*nx))return false;
      }
      if(tx<tz){j+=sx;tx+=step/Math.abs(dx);}
      else{j+=sz*nx;tz+=step/Math.abs(dz);}
      if(!pass(j))return false;
    }
    return j===end;
  }
  slide(start,delta){
    const p={x:start.x,z:start.z};
    const steps=Math.min(96,Math.ceil(Math.hypot(delta.x,delta.z)/this.cell));
    let blocked=false;
    const dx=steps?delta.x/steps:0,dz=steps?delta.z/steps:0;
    for(let n=0;n<steps;n++){
      const end={x:p.x+dx,z:p.z+dz};
      if(this.clear(p,end)){p.x=end.x;p.z=end.z;continue;}
      blocked=true;
      // Approach the contact before sliding. Axis-first stepping would
      // cut corners and stop a whole frame short of the wall at low FPS.
      let lo=0,hi=1;
      for(let i=0;i<7;i++){
        const t=(lo+hi)/2;
        if(this.clear(p,{x:p.x+dx*t,z:p.z+dz*t}))lo=t;
        else hi=t;
      }
      p.x+=dx*lo;p.z+=dz*lo;
      if(!dx||!dz)break;
      const alongX=this.clear(p,{x:end.x,z:p.z});
      const alongZ=this.clear(p,{x:p.x,z:end.z});
      if(alongX&&(!alongZ||Math.abs(dx)>Math.abs(dz)))p.x=end.x;
      else if(alongZ)p.z=end.z;
      else break;
    }
    delta.x=p.x-start.x;delta.z=p.z-start.z;delta.y=0;
    return blocked;
  }
  route(from,to){
    const start=this.index(from.x,from.z),goal=this.index(to.x,to.z);
    if(this.grid[start]!==FREE||this.grid[goal]!==FREE)return null;
    const points=[{x:from.x,y:this.eye,z:from.z}];
    if(!this.clear(from,to)){
      const n=this.width,prev=new Int32Array(this.grid.length).fill(-1);
      const queue=new Int32Array(prev.length);
      queue[0]=start;prev[start]=start;
      let tail=1;
      for(let i=0;i<tail&&prev[goal]===-1;i++){
        const j=queue[i];
        for(const dz of [0,-n,n])for(const dx of [0,-1,1]){
          const k=j+dz+dx;
          if(prev[k]!==-1||this.grid[k]!==FREE)continue;
          if(dx&&dz&&(this.grid[j+dx]!==FREE||this.grid[j+dz]!==FREE))continue;
          prev[k]=j;queue[tail++]=k;
        }
      }
      if(prev[goal]===-1)return null;
      const path=[to];
      for(let k=goal;k!==start;k=prev[k])path.push(this.point(k));
      // Pull straight segments through open rooms without smoothing corners
      // across partitions. Bound work on very large scans.
      for(let i=path.length-1;i>=0;i--){
        if(i>0&&this.clear(points.at(-1),path[i-1]))continue;
        if(!this.clear(points.at(-1),path[i]))return null;
        points.push(path[i]);
      }
    }else points.push({x:to.x,y:this.eye,z:to.z});
    let length=0;
    const times=points.map((p,i)=>length+=i?distance(points[i-1],p)*this.scale:0);
    return {points,times,length};
  }
}
