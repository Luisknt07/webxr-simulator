import sketch from '../shared/sketch.cjs';

const {media,mix,rgb}=sketch.pigments;
const clamp=v=>v<0?0:v>1?1:v;
const smooth=v=>v*v*(3-2*v);
const tileSize=96;
function noise(x,y){
  let v=Math.imul(x|0,374761393)+Math.imul(y|0,668265263);
  v=Math.imul(v^(v>>>13),1274126177);
  return ((v^(v>>>16))>>>0)/4294967296;
}
// Continuous pores in paper coordinates, independent of texture resolution.
function pores(x,y){
  const i=Math.floor(x),j=Math.floor(y),u=smooth(x-i),v=smooth(y-j);
  return (noise(i,j)*(1-u)+noise(i+1,j)*u)*(1-v)+
    (noise(i,j+1)*(1-u)+noise(i+1,j+1)*u)*v;
}
// Slope of a smooth, irregular height profile. Vary the spacing of
// bundles instead of repeating a sine wave that aliases at display scale.
function grooves(u,seed){
  const i=Math.floor(u),t=u-i;
  return (noise(i+1,seed)-noise(i,seed))*6*t*(1-t);
}

// A tilted tip sweeps an ellipse. Transform distances into tip space so
// changing direction changes the width without leaving gaps between events.
function nib(p,flip){
  if(p?.flat==null||p.flat===100)return null;
  const angle=p.angle*Math.PI/180,c=Math.cos(angle)*flip,s=Math.sin(angle);
  const thin=p.flat/100,k=1/(thin*thin)-1;
  return {xx:1+k*s*s,xy:-k*s*c,yy:1+k*c*c,c,s,thin};
}
function crossWidth(tip,cos,sin){
  if(!tip)return 1;
  return Math.hypot(tip.s*cos-tip.c*sin,tip.thin*(tip.c*cos+tip.s*sin));
}
function expansion(p){
  return p?.bleed!=null?1+p.wet*p.bleed*.014:1;
}

// A small colour reservoir in physical sheet coordinates. Wetness at the
// time of the *next* stroke is the same in a print, replay or undo.
class Paper {
  constructor(size){
    this.scale=448/Math.max(...size);
    this.width=Math.ceil(size[0]*this.scale);
    this.height=Math.ceil(size[1]*this.scale);
    const n=this.width*this.height;
    this.tint=new Uint32Array(n);
    this.expiry=new Float64Array(n);
    this.life=new Float32Array(n);
    this.lastExpiry=0;
  }
  contact(x,y,time,dry){
    const i=Math.floor(y*this.scale)*this.width+Math.floor(x*this.scale);
    if(x<0||y<0||x*this.scale>=this.width||y*this.scale>=this.height)return 0;
    if(dry)return this.powder?.[i]||0;
    if(!(this.expiry[i]>time)||this.expiry[i]-time>this.life[i]+.1)return 0;
    const t=clamp((this.expiry[i]-time)/this.life[i]);
    return smooth(t);
  }
  sample(x,y,time,dry){
    const wet=this.contact(x,y,time,dry);
    if(!wet)return null;
    const i=Math.floor(y*this.scale)*this.width+Math.floor(x*this.scale);
    return {color:'#'+this.tint[i].toString(16).padStart(6,'0'),wet};
  }
  apply(path,s,tip){
    const p=s.paint,life=p?media[p.kind].seconds*1000*p.wet:0;
    const dry=p?.grain!=null;
    if(dry&&!this.powder)this.powder=new Float32Array(this.width*this.height);
    if(!life&&!this.lastExpiry&&!this.powder)return;
    const c=this.scale,spread=p?.bleed!=null?1+.72*(expansion(p)-1):1;
    for(let j=0;j<path.length;j++){
      const b=path[j],a=path[j-1]||b;
      const n=Math.min(1024,Math.max(1,Math.ceil(b.step*c/Math.max(.7,Math.min(a.r,b.r)*c*.36*(tip?.thin??1)))));
      const dx=b.x-a.x,dy=b.y-a.y;
      for(let k=1;k<=n;k++){
        const t=k/n,x=(a.x+(b.x-a.x)*t)*c,y=(a.y+(b.y-a.y)*t)*c;
        const r=Math.max(.65,(a.r+(b.r-a.r)*t)*c*spread);
        for(let iy=Math.max(0,Math.floor(y-r));iy<=Math.min(this.height-1,y+r);iy++){
          for(let ix=Math.max(0,Math.floor(x-r));ix<=Math.min(this.width-1,x+r);ix++){
            const u=ix+.5-x,v=iy+.5-y;
            const dist=(tip?tip.xx*u*u+2*tip.xy*u*v+tip.yy*v*v:u*u+v*v)/(r*r);
            if(dist>=1)continue;
            const i=iy*this.width+ix;
            if(this.powder)this.powder[i]=dry?b.load*(1-dist*.54)*(s.opacity??1):
              s.brush==='eraser'?this.powder[i]*(1-(s.opacity??1)):0;
            if(s.brush==='eraser'&&s.opacity<1){
              this.expiry[i]-=this.life[i]*s.opacity;
            }else if(life||dry){
              const span=life*(1-.54*dist)*(.3+.7*b.load)*(s.opacity??1);
              const side=dx*(iy+.5-y)-dy*(ix+.5-x);
              const ink=Math.abs(side)<b.step*r*.36?b.ink:side>0?b.right:b.left;
              this.tint[i]=(ink[0]<<16)|(ink[1]<<8)|ink[2];
              this.life[i]=span;this.expiry[i]=p.time+span;
              if(this.expiry[i]>this.lastExpiry)this.lastExpiry=this.expiry[i];
            }else this.expiry[i]=0;
          }
        }
      }
    }
  }
}

// Sample pickup at fixed distances, including on a quick two-event flick.
// Pigment is carried away from the contact and gradually replaced by the
// paint remaining in the brush. All path lengths here are metres.
function contacts(s,size,paper,flip,tip){
  const p=s.paint,style=p&&media[p.kind],out=[];
  let travel=s.paintOffset||0,prior=null;
  const carried=[s.color,s.color,s.color];
  const dry=p?.grain!=null;
  const paint=p&&!p.overDry&&p.pickup!==0&&(dry?!!paper.powder:p.wet>0&&style.seconds>0&&paper.lastExpiry>p.time);
  const reach=Math.max(.00075,Math.min(.004,s.width*.32));
  for(let j=0;j<s.points.length;j++){
    const v=s.points[j],x=size[0]*.5+v[0]*flip,y=size[1]*.5-v[1];
    const r=sketch.widthAt(s,j)*.5*(s.spread?.[j]??sketch.footprint(s.brush,s.pressure?.[j]));
    const a=prior||{x,y,r},dx=x-a.x,dy=y-a.y,length=Math.hypot(dx,dy);
    const count=paint?Math.min(320,Math.max(1,Math.ceil(length/reach))):1;
    const step=length/count;
    for(let i=1;i<=count;i++){
      const t=i/count,u=a.x+dx*t,v=a.y+dy*t;
      travel+=step;
      const load=p?p.load*Math.exp(-travel*(.18+1.6*p.drag)*(1.08-.68*p.wet)/(.08+1.14*p.load)):1;
      const radius=a.r+(r-a.r)*t;
      // Track both sides separately so a grazing pass only stains the
      // bristles touching the wet region.
      const breadth=length?radius*crossWidth(tip,dx/length,dy/length):radius;
      const across=paint&&breadth*paper.scale>1&&length ? .68*breadth/length:0;
      // A light touch picks up less colour. Interpolate so a change in
      // pressure does not flood the full segment between tablet events.
      const pressure=s.pressure?.[j]??.5;
      const start=s.pressure?.[j-1]??pressure;
      const contact=.6+.8*(start+(pressure-start)*t);
      if(paint)for(let k=0;k<(across?3:1);k++){
        const offset=k===0?0:k===1?-across:across;
        const other=paper.sample(u-dy*offset,v+dx*offset,p.time,dry);
        const amount=other?clamp(contact*other.wet*(dry?1:p.wet)*(1-.5*load)*(p.pickup==null?1:p.pickup/65)):0;
        const target=amount?mix(s.color,other.color,amount):s.color;
        if(target===carried[k])continue;
        const flow=prior?1-Math.exp(-step*contact/(.003+s.width*(other?.wet ? .22:1.3))):1;
        carried[k]=mix(carried[k],target,flow);
      }
      if(!across)carried[1]=carried[2]=carried[0];
      const last=out.at(-1);
      // Straight runs of the same pigment need just their endpoints, even
      // though the wet field must still be sampled all along the segment.
      const tint=carried.join(''),ink=last?.tint===tint?last.ink:rgb(carried[0]);
      const point={x:u,y:v,r:radius,step,travel,load,tint,ink,
        left:carried[0]===carried[1]?ink:rgb(carried[1]),right:carried[0]===carried[2]?ink:rgb(carried[2])};
      if(i>1&&last.tint===tint&&out.at(-2)?.tint===tint&&last.step<.035){
        point.step+=last.step;out[out.length-1]=point;
      }else out.push(point);
    }
    prior={x,y,r};
  }
  return out;
}

// Index only the tiles intersected by a stroke. The same scratch tile is
// reused regardless of print size. A point is covered once per pass, even
// if a pen sends hundreds of overlapping contacts.
function indexPath(path,s,kx,ky,width,height,tip){
  const tiles=new Map(),stride=Math.ceil(width/tileSize);
  const spread=s.paint.bleed!=null?expansion(s.paint):1+s.paint.wet*(s.paint.kind==='wash' ? .47:.08);
  for(let i=0;i<path.length;i++){
    const b=path[i],a=path[i-1]||b;
    if(!i&&path.length>1)continue;
    const r=spread*Math.max(a.r,b.r)+1.1/Math.min(kx,ky);
    const x0=Math.max(0,Math.floor((Math.min(a.x,b.x)-r)*kx));
    const x1=Math.min(width,Math.ceil((Math.max(a.x,b.x)+r)*kx));
    const y0=Math.max(0,Math.floor((Math.min(a.y,b.y)-r)*ky));
    const y1=Math.min(height,Math.ceil((Math.max(a.y,b.y)+r)*ky));
    if(x1<=x0||y1<=y0)continue;
    const dx=b.x-a.x,dy=b.y-a.y,len=Math.hypot(dx,dy);
    const edge={a,b,x0,x1,y0,y1,dx,dy,cos:len?dx/len:1,sin:len?dy/len:0,inv:len?1/(len*len):0};
    if(tip){
      const du=tip.xx*dx+tip.xy*dy,dv=tip.xy*dx+tip.yy*dy;
      edge.u=du;edge.v=dv;edge.inv=len?1/(du*dx+dv*dy):0;
      edge.cross=crossWidth(tip,edge.cos,edge.sin);
    }
    for(let iy=Math.floor(y0/tileSize);iy*tileSize<y1;iy++){
      for(let ix=Math.floor(x0/tileSize);ix*tileSize<x1;ix++){
        const id=iy*stride+ix;
        if(!tiles.has(id))tiles.set(id,{x:ix*tileSize,y:iy*tileSize,edges:[]});
        tiles.get(id).edges.push(edge);
      }
    }
  }
  return {tiles,spread};
}

function raster(tile,work,s,kx,ky,spread,tip,paper){
  const {dist,edge,times,image}=work,rgba=image.data,p=s.paint;
  dist.fill(2);rgba.fill(0);
  const pixel=1/Math.min(kx,ky);
  for(let n=0;n<tile.edges.length;n++){
    const e=tile.edges[n],{a,b,dx,dy,inv}=e;
    const x0=Math.max(tile.x,e.x0),x1=Math.min(tile.x+tileSize,e.x1);
    const y0=Math.max(tile.y,e.y0),y1=Math.min(tile.y+tileSize,e.y1);
    for(let y=y0;y<y1;y++){
      const v=(y+.5)/ky-a.y;
      for(let x=x0,index=(y-tile.y)*tileSize+x0-tile.x;x<x1;x++,index++){
        const u=(x+.5)/kx-a.x,t=clamp((tip?e.u*u+e.v*v:dx*u+dy*v)*inv);
        const r=(a.r+(b.r-a.r)*t)*spread;
        const du=u-dx*t,dv=v-dy*t;
        const d=tip?tip.xx*du*du+2*tip.xy*du*dv+tip.yy*dv*dv:du*du+dv*dv;
        const score=d/((r+.57*pixel)**2);
        if(score>=1||score>=dist[index])continue;
        dist[index]=score;edge[index]=n;times[index]=t;
      }
    }
  }
  const {kind,wet,body,drag}=p;
  const fibres=Math.min(78,Math.max(7,Math.round(s.width*1900)));
  for(let i=0;i<dist.length;i++){
    if(dist[i]>=1)continue;
    const e=tile.edges[edge[i]],{a,b}=e,t=times[i];
    const x=(tile.x+i%tileSize+.5)/kx,y=(tile.y+Math.floor(i/tileSize)+.5)/ky;
    const r=(a.r+(b.r-a.r)*t)*spread;
    const radius=Math.sqrt(dist[i])*(r+.57*pixel);
    const z=radius/Math.max(r,pixel*.34);
    const lateral=((y-a.y)*e.cos-(x-a.x)*e.sin)/Math.max(r*(e.cross??1),pixel*.34);
    const length=a.travel+b.step*t,load=a.load+(b.load-a.load)*t;
    const grain=noise(x*3700,y*3700);
    const tooth=noise(x*1240,y*1240);
    let alpha=clamp(.5+(r-radius)/pixel),light=1,glint=0;
    if(p.bleed!=null){
      // Capillary reach follows local paper fibres and the moisture of the
      // previous wash. Pool pigment at the advancing front, fade inside it.
      const water=wet*p.bleed/100;
      const moisture=water&&!p.overDry?paper.contact(x,y,p.time,false):0;
      const fibre=pores(x*530,y*475),bloom=pores(x*119,y*93);
      const reach=1+water*(.64+.37*moisture+.48*(bloom-.45)+.19*(fibre-.5));
      const front=z*spread/reach;
      const pool=Math.exp(-((front-.91+.075*water)**2)/(.002+.007*water));
      const soft=1-smooth(clamp((front-.83+.16*water)/(.17+.16*water)));
      const stain=(.94+.2*(grain-.5)+(bloom-.5)*(.19+.42*water)+(fibre-.5)*(.13+.6*drag));
      alpha*=soft*load*stain*(.85-.4*wet+.21*body+pool*(.22+.36*water)*(1-.72*moisture));
      light-=pool*.12*water;
    }else if(p.grain!=null){
      // Charcoal breaks across clusters of fibres. Softer pastel packs
      // into the depressions and coats the raised side of the tooth.
      const amount=p.grain/100,charcoal=kind==='charcoal';
      const fibre=pores(x*610,y*780),patch=pores(x*165,y*220);
      const powder=(.44*grain+.32*tooth+.24*fibre-.5);
      const breakUp=powder*(charcoal?2.35:1.62)+(patch-.5)*(charcoal ? .6 :.32);
      const fade=1-z*z*(charcoal ? .65 :.33);
      const mass=load*(1+body*.47)*fade;
      alpha*=clamp(mass+breakUp*amount*(.48+drag)*Math.min(1,load*2.8));
      light+=amount*((fibre-.5)*.26+(grain-.5)*.15);
    }else if(p.relief!=null){
      // Differentiate the blade shoulders and bristle ridges in the
      // transverse direction. Illumination stays fixed on the sheet when
      // the brush reverses, including across tile boundaries and in print.
      const blade=kind==='knife',side=Math.abs(lateral),thick=p.relief*.01*body;
      const bundles=Math.max(2,s.width*260);
      const phase=lateral*bundles+(pores(length*33,lateral*4)-.5)*(.27+.35*drag);
      const soft=clamp(r*(e.cross??1)/(pixel*bundles)-.6);
      const streak=(pores(phase*2.77,length*10)-.5)*soft;
      const ridge=blade ? .9 :.78,delta=side-ridge;
      const shoulder=Math.exp(-delta*delta*(blade?195:52));
      const dry=(1-wet)*(.2+.8*drag);
      const slip=(streak*(blade ? .53 :1.38)+(tooth-.5)*.81+(grain-.5)*.48)*dry;
      const cover=load*(1.1+.24*body-.43*wet);
      alpha*=clamp(cover+slip*Math.min(1,load*3)+shoulder*thick*.3-
        (blade?0:clamp((z-.74)*3.85)*(.13+dry*.7)));
      const strands=grooves(phase,17)+.57*grooves(phase*2.33,41);
      const slope=thick*load*(Math.sign(lateral)*delta*shoulder*(blade?27:11)+
        (blade ? .14 :.57)*strands*soft+.22*streak+.21*(grain-.5));
      const facing=.62*e.sin-.78*e.cos;
      const normal=1/Math.sqrt(1+slope*slope);
      light=1+.65*((1+slope*facing)*normal-1)+thick*(.18*shoulder+.28*streak);
      glint=thick*load*Math.max(0,slope*facing)*normal*(.23+.18*wet);
    }else if(kind==='wash'){
      const paper=pores(x*327,y*327),bloom=pores(x*104,y*104);
      const edge=z+(paper-.5)*(.04+.09*wet)+(bloom-.5)*.085*wet;
      const pool=Math.exp(-((edge-.80)**2)/.011);
      alpha*=clamp((1-edge)*6)*load*(.81-.35*wet+pool*.29*wet+body*.2)*
        (.91+.18*grain+(bloom-.5)*.28*wet+(paper-.5)*(.22+drag));
    }else if(kind==='charcoal'||kind==='graphite'||kind==='pastel'){
      const graininess=kind==='charcoal'?1:kind==='pastel' ? .75:.48;
      const fade=clamp(1-z*z*graininess*.7);
      alpha*=clamp(load*(1+body*.45)*fade+(grain+.7*tooth-.93)*graininess*(.52+drag));
      light+=graininess*(tooth-.5)*.36;
    }else if(kind==='sponge'){
      const holes=pores(x*525,y*525)*.64+pores(x*1170,y*1170)*.36;
      alpha*=clamp((holes+load*.48+wet*.14+body*.13-.70)*(3+drag*2))*clamp((1-z)*3)*(.6+.4*grain);
    }else if(kind==='ink'){
      const angle=Math.abs(.72*e.cos-.69*e.sin);
      alpha=clamp(.5+(r*(.27+.68*angle+.27*body)-radius)/pixel)*load;
    }else{
      // Bundles bend slightly with travel. Their pressure tracks the contact
      // radius. Ridges are lit across the stroke, not in screen space.
      const blade=kind==='knife',ridge=blade?Math.exp(-((Math.abs(lateral)-.87)**2)*420):0;
      if(blade){
        const beyond=Math.abs((x-a.x-e.dx*t)*e.cos+(y-a.y-e.dy*t)*e.sin);
        alpha*=clamp(.5+(r*(.18+.13*lateral+.07*tooth)-beyond)/pixel);
      }
      const phase=lateral*fibres*.5+Math.sin(length*180+lateral*6)*(.04+.14*drag);
      const hair=noise(100+phase,17),soft=clamp((2*r/pixel)/fibres-.24);
      const strand=(hair-.5)*soft;
      const dry=(1-wet)*(.2+.8*drag);
      const cover=load*(1.05+.24*body-.4*wet);
      const slip=(strand*1.55+(tooth-.5)*.94+(grain-.5)*.62)*dry*Math.min(1,load*3);
      alpha*=clamp(cover+slip+ridge*.4-(blade?0:clamp((z-.74)*3.85)*(.13+dry*.7)));
      light+=body*((blade ? .12:.42)*strand+.1*(grain-.5)+
        (.17*Math.sin(phase*6.283)*soft+.36*ridge)*(.7*e.cos+.65*e.sin));
    }
    const p0=i*4;
    const from=lateral<0?a.left:a.right,to=lateral<0?b.left:b.right;
    const weight=clamp(Math.abs(lateral)/.68);
    for(let c=0;c<3;c++){
      const centre=a.ink[c]+(b.ink[c]-a.ink[c])*t;
      const tint=centre+(from[c]+(to[c]-from[c])*t-centre)*weight;
      rgba[p0+c]=tint*light+(255-tint)*glint;
    }
    rgba[p0+3]=255*clamp(alpha)*(s.opacity??1);
  }
}

export default class PaintLayer {
  constructor(dom){this.dom=dom;this.papers=new WeakMap();}
  reset(d){this.papers.delete(d);}
  draw(d,s,size=[2.4,1.4],source=d){
    if(!d.canvas||!d.drawImage||!d.setTransform)return false;
    let paper=this.papers.get(source);
    if(!s.paint&&(!paper||s.controller))return false;
    if(!paper){paper=new Paper(size);this.papers.set(source,paper);}
    const pass=flip=>{
      const tip=nib(s.paint,flip);
      return {tip,path:contacts(s,size,paper,flip,tip)};
    };
    const paths=[pass(1)];
    if(s.mirror&&s.points.some(p=>p[0]!==0))paths.push(pass(-1));
    if(s.paint){
      if(!this.work){
        const canvas=this.dom.createElement('canvas');
        const ctx=canvas.getContext('2d',{willReadFrequently:true}),n=tileSize*tileSize;
        this.work={canvas,ctx,image:ctx.createImageData(tileSize,tileSize),dist:new Float32Array(n),
          edge:new Uint32Array(n),times:new Float32Array(n)};
      }
      const {canvas,ctx,image}=this.work;
      const {width,height}=d.canvas,kx=width/size[0],ky=height/size[1];
      d.save();d.setTransform(1,0,0,1,0,0);
      if(s.blend&&s.blend!=='normal')d.globalCompositeOperation=s.blend;
      for(const {path,tip} of paths){
        const {tiles,spread}=indexPath(path,s,kx,ky,width,height,tip);
        // Batch adjacent transfers. One upload per horizontal run instead
        // of forcing a GPU snapshot for every small CPU tile.
        const runs=[...tiles.values()].sort((a,b)=>a.y-b.y||a.x-b.x);
        if(canvas.width<width||canvas.height!==tileSize){canvas.width=width;canvas.height=tileSize;}
        for(let i=0;i<runs.length;){
          const {x,y}=runs[i];let end=x;
          do{
            raster(runs[i],this.work,s,kx,ky,spread,tip,paper);
            ctx.putImageData(image,end,0);end+=tileSize;i++;
          }while(runs[i]?.y===y&&runs[i].x===end);
          const span=Math.min(end,width)-x;
          d.drawImage(canvas,x,0,span,tileSize,x,y,span,tileSize);
        }
      }
      d.restore();
    }
    if(!s.controller)for(const {path,tip} of paths)paper.apply(path,s,tip);
    return !!s.paint;
  }
}
