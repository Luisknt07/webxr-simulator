'use strict';
const geo=require('../project-model/shared/panorama-geo.cjs');
const land=require('./world-land.json');
const {clamp,wrap,project,unproject}=geo;
const ring=(ctx,x,y,r,color,edge,width=2)=>{
  ctx.beginPath();ctx.arc(x,y,r,0,Math.PI*2);ctx.fillStyle=color;ctx.fill();
  if(edge){ctx.strokeStyle=edge;ctx.lineWidth=width;ctx.stroke();}
};
let coast;

// Single projection for the editor, mini-map, expanded map and headset texture.
// Pixel sizes below are logical pixels, independent of screen density.
class TourMapCanvas{
  constructor(invalidate){
    this.invalidate=invalidate;this.tiles=new Map();this.pins=[];this.places=[];
    this.zoom=2;this.center={x:.5,y:.44};this.width=500;this.height=350;
  }
  set(stops,index){
    this.stops=stops;this.index=index;
    this.local=stops.every(s=>Number.isFinite(s.x)&&Number.isFinite(s.z));
    this.places=stops.map(s=>s.geo?project(s.geo):null);
    this.home();
  }
  get geographic(){return !!(this.editor||this.showDevice||this.places.some(Boolean));}
  get selected(){return this.stops[this.index];}
  get scale(){return 256*2**this.zoom;}
  home(){
    this.follow=false;this.showDevice=false;this.all=false;
    if(this.places[this.index])this.focus(this.selected.geo,this.streets?16:4);
    else this.fit();
  }
  focus(point,zoom){
    this.center=project(point);this.zoom=zoom;this.all=false;
  }
  locate(){
    if(!this.fix)return;
    this.follow=true;this.showDevice=true;
    this.focus(this.fix,clamp(Math.floor(Math.log2(40075017*Math.cos(this.fix.lat*Math.PI/180)/(this.fix.accuracy*5+10))),1,18));
  }
  fit(){
    this.all=true;this.follow=false;this.showDevice=false;
    const points=this.places.filter(Boolean);
    if(this.fix)points.push(project(this.fix));
    const {x,y,w,h}=geo.bounds(points);
    this.center={x,y};
    this.zoom=clamp(this.fitZoom(w,h),0,17);
  }
  point(x,y){
    return unproject({x:this.center.x+(x-this.width/2)/this.scale,y:this.center.y+(y-this.height/2)/this.scale});
  }
  pixel(p){
    return {x:this.width/2+wrap(p.x-this.center.x)*this.scale,y:this.height/2+(p.y-this.center.y)*this.scale};
  }
  pan(dx,dy){
    if(!this.geographic)return;
    this.all=this.follow=false;
    this.center={x:((this.center.x-dx/this.scale)%1+1)%1,y:clamp(this.center.y-dy/this.scale,0,1)};
    this.invalidate();
  }
  magnify(step,x=this.width/2,y=this.height/2){
    if(!this.geographic)return;
    const before=this.scale;this.zoom=clamp(this.zoom+step,0,19);
    this.pan((x-this.width/2)*(1-this.scale/before),(y-this.height/2)*(1-this.scale/before));
  }
  streetsLayer(){
    this.streets=!this.streets;
    if(this.streets&&this.zoom<8&&!this.all)this.zoom=16;
    if(!this.streets&&this.zoom>7&&!this.follow&&!this.editor)this.home();
    this.invalidate();
  }
  tile(z,x,y){
    const key=z+'/'+x+'/'+y;
    if(this.tiles.has(key)){
      const img=this.tiles.get(key);this.tiles.delete(key);this.tiles.set(key,img);return img;
    }
    const img=new Image();
    img.crossOrigin='anonymous';img.referrerPolicy='strict-origin-when-cross-origin';
    img.onload=img.onerror=()=>{if(this.streets)this.invalidate();};
    img.src='https://tile.openstreetmap.org/'+key+'.png';
    this.tiles.set(key,img);
    if(this.tiles.size>48){
      const oldest=this.tiles.keys().next().value,old=this.tiles.get(oldest);
      old.onload=old.onerror=null;this.tiles.delete(oldest);
    }
    return img;
  }
  ground(c,w,h){
    const scale=this.scale,z=this.zoom;
    const x=Math.round(w/2-this.center.x*scale),y=Math.round(h/2-this.center.y*scale);
    c.fillStyle=z<=7?'#a6cfda':'#dde9e0';c.fillRect(0,0,w,h);
    if(z<=7){
      coast??=new Path2D(land.path);
      for(let i=Math.floor(-x/scale);i<Math.ceil((w-x)/scale);i++){
        c.save();c.translate(x+i*scale,y);c.scale(scale/land.extent,scale/land.extent);
        c.fillStyle='#e2ecda';c.fill(coast,'evenodd');
        c.strokeStyle='#7ba89f';c.lineWidth=land.extent/scale*.65;c.stroke(coast);c.restore();
      }
    }
    c.strokeStyle='rgba(30,95,100,.13)';c.lineWidth=1;c.beginPath();
    for(let a=x%64;a<w;a+=64){c.moveTo(a,0);c.lineTo(a,h);}
    for(let b=y%64;b<h;b+=64){c.moveTo(0,b);c.lineTo(w,b);}
    c.stroke();
    this.unavailable=false;
    if(!this.streets)return;
    const n=2**z;
    for(let i=Math.floor(-x/256);i<Math.ceil((w-x)/256);i++){
      for(let j=Math.max(0,Math.floor(-y/256));j<Math.min(n,Math.ceil((h-y)/256));j++){
        const img=this.tile(z,((i%n)+n)%n,j);
        if(img.complete&&img.naturalWidth)c.drawImage(img,x+i*256,y+j*256,256,256);
        else if(img.complete)this.unavailable=true;
      }
    }
  }
  schematic(w,h,small){
    const s=this.stops;
    if(!this.local){
      const count=Math.min(s.length,small?9:32);
      return s.map((_,i)=>{
        const slot=(i-this.index+s.length)%s.length;
        if(slot>=count)return null;
        const t=slot*2*Math.PI/count;
        return {x:w/2+(w/2-28)*Math.sin(t),y:h/2-(h/2-25)*Math.cos(t)};
      });
    }
    const xs=s.map(p=>p.x),zs=s.map(p=>p.z);
    const minX=Math.min(...xs),maxX=Math.max(...xs),minZ=Math.min(...zs),maxZ=Math.max(...zs);
    const scale=this.localScale=Math.min((w-48)/(maxX-minX+1),(h-44)/(maxZ-minZ+1));
    return s.map(p=>({x:w/2+(p.x-(minX+maxX)/2)*scale,y:h/2+(p.z-(minZ+maxZ)/2)*scale}));
  }
  markers(positions,r,geographic){
    const pins=[];
    // Keep the current photo at its true location and combine nearby markers
    // until the map has enough pixels to select them individually.
    const order=positions.map((_,i)=>i).sort((a,b)=>(b===this.index)-(a===this.index));
    for(const i of order){
      const p=positions[i];
      if(!p||p.x<0||p.x>this.width||p.y<0||p.y>this.height)continue;
      const cluster=geographic&&pins.find(q=>Math.hypot(q.x-p.x,q.y-p.y)<2*r+7);
      if(cluster)cluster.members.push(i);
      else pins.push({...p,index:i,members:[i]});
    }
    return pins.reverse();
  }
  expand(index){
    const pin=this.pins.find(p=>p.index===index);
    if(!pin||pin.members.length===1||this.zoom>=19)return false;
    const {x,y,w,h}=geo.bounds(pin.members.map(i=>this.places[i]));
    this.all=this.follow=false;this.center={x,y};
    this.zoom=clamp(this.fitZoom(w,h),this.zoom+1,19);
    this.invalidate();
    return true;
  }
  fitZoom(w,h){
    const scale=Math.min(Math.max(1,this.width-72)/Math.max(.000001,w),Math.max(1,this.height-70)/Math.max(.000001,h));
    return Math.floor(Math.log2(scale/256));
  }
  paint(canvas,{width:w,height:h,density=1,small=false,peers=[],yaw=0}){
    if(!w||!h)return;
    const changed=this.width!==w||this.height!==h;
    this.width=w;this.height=h;
    if(this.all&&changed)this.fit();
    if(canvas.width!==w*density||canvas.height!==h*density){canvas.width=w*density;canvas.height=h*density;}
    const c=canvas.getContext('2d');
    c.setTransform(density,0,0,density,0,0);c.textAlign='center';c.textBaseline='middle';
    const map=this.geographic;
    if(map)this.ground(c,w,h);
    else{
      c.fillStyle='#173c46';c.fillRect(0,0,w,h);
      c.fillStyle='#47747a';
      for(let x=6;x<w;x+=20)for(let y=6;y<h;y+=20)c.fillRect(x,y,1.5,1.5);
    }
    const positions=map?this.places.map(p=>p&&this.pixel(p)):this.schematic(w,h,small);
    c.strokeStyle=map?'#24675eb5':'#83cfc3';c.lineWidth=small?2:3;c.setLineDash([5,5]);
    const ids=new Map(this.stops.map((s,i)=>[s.id,i]));
    this.stops.forEach((s,i)=>{
      const a=positions[i];if(!a)return;
      const next=s.points?s.points.filter(p=>p.kind==='link').map(p=>ids.get(p.to)):[i+1];
      for(const j of next){
        const b=positions[j];
        if(!b||map&&Math.abs(a.x-b.x)>this.scale/2)continue;
        if(map&&geo.distance(s.geo,this.stops[j].geo)>200000)continue;
        c.beginPath();c.moveTo(a.x,a.y);c.lineTo(b.x,b.y);c.stroke();
      }
    });
    c.setLineDash([]);
    const mpp=map?40075017*Math.cos(unproject(this.center).lat*Math.PI/180)/this.scale:this.local?1/this.localScale:0;
    const gps=map&&this.fix&&this.pixel(project(this.fix));
    if(gps)ring(c,gps.x,gps.y,clamp(this.fix.accuracy/mpp,9,5000),'#007cf033','#007cf0',1);
    const r=small?10:17;
    this.pins=this.markers(positions,r,map);
    for(const {x,y,index:i,members} of this.pins){
      const selected=i===this.index,cluster=members.length>1;
      if(selected&&(this.local&&!map||map&&Number.isFinite(this.selected.geo?.bearing))){
        const dir=(yaw+(this.selected.geo?.bearing||0)-90)*Math.PI/180;
        c.fillStyle=map?'#07584488':'#9df7d680';
        c.beginPath();c.moveTo(x,y);c.arc(x,y,r*3.1,dir-.59,dir+.59);c.closePath();c.fill();
      }
      if(selected)ring(c,x,y,r+5,'#ffb52e88','#fff');
      ring(c,x,y,r,selected?'#ffbf51':cluster?'#116659':'#103843',selected?'#573e12':'#fff');
      c.font='bold '+(small?11:16)+'px system-ui';c.fillStyle=selected?'#2e210c':'#fff';c.fillText(cluster?'×'+members.length:String(i+1),x,y,r*1.75);
      const count=peers.filter(peer=>members.includes(peer.index)).length;
      if(count){
        ring(c,x+r,y-r,small?6:11,'#7044ad','#fff',1.5);
        c.font='bold '+(small?9:12)+'px system-ui';c.fillStyle='#fff';c.fillText(String(count),x+r,y-r);
      }
    }
    if(gps)ring(c,gps.x,gps.y,small?5:8,'#006fda','#fff',2);
    if(!small&&mpp){
      const order=10**Math.floor(Math.log10(108*mpp));
      const units=([5,2].find(k=>k*order<=108*mpp)||1)*order;
      const length=units/mpp;
      c.fillStyle='#fffffff0';c.fillRect(12,h-41,length+26,31);
      c.fillStyle='#10343c';c.font='bold 12px system-ui';
      c.fillText(units<1?Math.round(units*100)+' cm':geo.meters(units),25+length/2,h-30);
      c.fillRect(25,h-20,length,3);
    }
    if(map){
      const credit=this.streets?'© OpenStreetMap contributors':'Natural Earth';
      c.font=(small?'10':'13')+'px system-ui';c.textAlign='right';
      c.fillStyle='#ffffffed';c.fillRect(w-c.measureText(credit).width-10,h-19,c.measureText(credit).width+10,19);
      c.fillStyle='#10343c';c.fillText(credit,w-5,h-9,Math.max(1,w-8));
      if(!small){
        ring(c,26,27,16,'#fff');c.fillStyle='#10343c';c.textAlign='center';c.font='bold 14px system-ui';c.fillText('N',26,27);
      }
    }
  }
  hit(x,y){
    let best=null,dist=23;
    for(const p of this.pins){
      const d=Math.hypot(x-p.x,y-p.y);
      if(d<=dist){dist=d;best=p.index;}
    }
    return best;
  }
  interact(canvas,select){
    const contacts=new Map();
    let moved=false,initial,separation;
    const xy=e=>{
      const box=canvas.getBoundingClientRect();
      return {x:(e.clientX-box.left)*this.width/box.width,y:(e.clientY-box.top)*this.height/box.height};
    };
    canvas.onpointerdown=e=>{
      if(e.button!==0)return;
      const p=xy(e);canvas.setPointerCapture(e.pointerId);
      moved=contacts.size>0;initial=p;contacts.set(e.pointerId,p);separation=0;
    };
    canvas.onpointermove=e=>{
      const a=contacts.get(e.pointerId);if(!a)return;
      const b=xy(e);contacts.set(e.pointerId,b);
      if(!moved&&Math.hypot(b.x-initial.x,b.y-initial.y)<6)return;
      moved=true;
      if(contacts.size===2){
        const other=Array.from(contacts.values()).find(point=>point!==b);
        const gap=Math.hypot(other.x-b.x,other.y-b.y);
        if(!separation)separation=gap;
        if(gap>separation*1.35||gap<separation/1.35){
          this.magnify(Math.sign(gap-separation),(other.x+b.x)/2,(other.y+b.y)/2);separation=gap;
        }
      }else this.pan(b.x-a.x,b.y-a.y);
    };
    canvas.onpointerup=e=>{
      if(!contacts.delete(e.pointerId)||moved)return;
      const {x,y}=xy(e);
      if(Math.hypot(x-initial.x,y-initial.y)>=6)return;
      const hit=this.hit(x,y);
      if(!this.expand(hit))select(hit,this.point(x,y));
    };
    canvas.onlostpointercapture=canvas.onpointercancel=e=>contacts.delete(e.pointerId);
    canvas.onwheel=e=>{
      if(!this.geographic)return;
      e.preventDefault();const {x,y}=xy(e);this.magnify(-Math.sign(e.deltaY),x,y);
    };
  }
  dispose(){
    for(const img of this.tiles.values())img.onerror=img.onload=null;
    this.tiles.clear();
  }
}
module.exports=TourMapCanvas;
