'use strict';
const THREE=require('three');

// One lightweight surface: no scene capture, blur pass, stand or opaque shell.
// Preserve the full rectangular UV domain used by mouse, hand and XR controls.
function geometry(width=1,height=1,radius=Math.min(width,height)*.045){
 const r=Math.min(radius,width/2,height/2),x=-width/2,y=-height/2,s=new THREE.Shape();
 s.moveTo(x+r,y);s.lineTo(x+width-r,y);s.quadraticCurveTo(x+width,y,x+width,y+r);s.lineTo(x+width,y+height-r);s.quadraticCurveTo(x+width,y+height,x+width-r,y+height);s.lineTo(x+r,y+height);s.quadraticCurveTo(x,y+height,x,y+height-r);s.lineTo(x,y+r);s.quadraticCurveTo(x,y,x+r,y);
 const g=new THREE.ShapeBufferGeometry(s,8),p=g.attributes.position,uv=g.attributes.uv;for(let i=0;i<p.count;i++)uv.setXY(i,p.getX(i)/width+.5,p.getY(i)/height+.5);uv.needsUpdate=true;return g;
}
function round(d,x,y,w,h,r,fill,stroke){
 d.fillStyle=fill;r=Math.min(r,w/2,h/2);
 if(!d.quadraticCurveTo||!d.fill){d.fillRect(x,y,w,h);return;}
 d.beginPath();d.moveTo(x+r,y);d.lineTo(x+w-r,y);d.quadraticCurveTo(x+w,y,x+w,y+r);d.lineTo(x+w,y+h-r);d.quadraticCurveTo(x+w,y+h,x+w-r,y+h);d.lineTo(x+r,y+h);d.quadraticCurveTo(x,y+h,x,y+h-r);d.lineTo(x,y+r);d.quadraticCurveTo(x,y,x+r,y);d.closePath();d.fill();if(stroke){d.strokeStyle=stroke;d.lineWidth=1;d.stroke();}
}
function paint(d,w,h,options={}){
 if(d.clearRect)d.clearRect(0,0,w,h);
 let fill=options.fill||'rgba(25,36,54,.82)';
 if(!options.fill&&d.createLinearGradient){fill=d.createLinearGradient(0,0,w,h);fill.addColorStop(0,'rgba(61,76,97,.88)');fill.addColorStop(.48,'rgba(29,42,61,.83)');fill.addColorStop(1,'rgba(17,29,46,.8)');}
 round(d,1,1,w-2,h-2,options.radius||Math.min(w,h)*.055,fill,options.stroke||'rgba(224,240,255,.32)');
}
function material(map,options={}){return new THREE.MeshBasicMaterial(Object.assign({map,toneMapped:false,transparent:true,depthTest:true,depthWrite:false},options));}
const {SpatialPanelFrame,SpatialPanelGrip,rotationGrip,handle:gripHandle} = require('./SpatialPanelGrip.cjs');
module.exports={geometry,round,paint,material,SpatialPanelFrame,SpatialPanelGrip,rotationGrip,gripHandle,paintSafetySign:require('./SafetySigns.cjs').paint};
