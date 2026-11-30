'use strict';

// Canvas counterpart of spatial-interface.css. No scene capture, extra render
// pass or per-frame blur is required for the native WebXR interface.
const colors=Object.freeze({bg:'#161e2b',card:'#253142',active:'#35465a',text:'#f4f7fc',dim:'#c0cbd9',accent:'#a6f1d9',dark:'#102d29',border:'#526276',danger:'#723b49',disabled:'#2b3543'});
function round(d,x,y,w,h,r,fill,stroke,width=1){
 r=Math.min(r,w/2,h/2);d.fillStyle=fill;if(stroke){d.strokeStyle=stroke;d.lineWidth=width;}
 if(!d.quadraticCurveTo||!d.fill){d.fillRect(x,y,w,h);if(stroke&&d.strokeRect)d.strokeRect(x,y,w,h);return;}
 d.beginPath();d.moveTo(x+r,y);d.lineTo(x+w-r,y);d.quadraticCurveTo(x+w,y,x+w,y+r);d.lineTo(x+w,y+h-r);d.quadraticCurveTo(x+w,y+h,x+w-r,y+h);d.lineTo(x+r,y+h);d.quadraticCurveTo(x,y+h,x,y+h-r);d.lineTo(x,y+r);d.quadraticCurveTo(x,y,x+r,y);d.closePath();d.fill();if(stroke)d.stroke();
}
function panel(d,width,height){
 if(d.clearRect)d.clearRect(0,0,width,height);
 let fill='rgba(22,30,43,.96)';if(d.createLinearGradient){fill=d.createLinearGradient(0,0,width,height);fill.addColorStop(0,'rgba(49,61,78,.97)');fill.addColorStop(.5,'rgba(26,35,49,.97)');fill.addColorStop(1,'rgba(18,27,39,.98)');}
 round(d,2,2,width-4,height-4,38,fill,'rgba(222,237,255,.32)',2);
 round(d,16,16,width-32,112,27,'rgba(255,255,255,.045)','rgba(255,255,255,.055)');
}
function icon(d,name,x,y,size,color=colors.text){
 if(!d.save||!d.translate||!d.scale||!d.arc||!d.stroke)return;
 d.save();d.translate(x-size/2,y-size/2);d.scale(size/24,size/24);d.strokeStyle=color;d.lineWidth=1.7;d.lineCap='round';d.lineJoin='round';
 const line=(...points)=>{d.beginPath();for(let i=0;i<points.length;i+=2)d[i?'lineTo':'moveTo'](points[i],points[i+1]);d.stroke();},circle=(a,b,r)=>{d.beginPath();d.arc(a,b,r,0,Math.PI*2);d.stroke();},box=(a,b,w,h)=>d.strokeRect(a,b,w,h);
 if(['scenes','workshop','modules'].includes(name)){for(let row=0;row<2;row++)for(let col=0;col<2;col++)box(3+col*11,3+row*11,7,7);}
 else if(['rooms','users'].includes(name)){circle(9,7,3);line(3,20,3,16,5,13,13,13,15,16,15,20);line(16,4,19,5,20,8,19,10);line(18,13,21,16,21,20);}
 else if(['account','avatar'].includes(name)){circle(12,7,4);line(4,21,4,17,7,13,17,13,20,17,20,21);}
 else if(name==='projects'){line(2,7,2,4,10,4,13,7,22,7,22,21,2,21,2,7,22,7);}
 else if(['practice','classroom','guide'].includes(name)){box(4,2,16,20);line(8,7,16,7);line(8,12,16,12);line(8,17,13,17);}
 else if(name==='progress'){line(3,3,3,21,22,21);line(7,17,7,12);line(13,17,13,8);line(19,17,19,4);}
 else if(name==='settings'){circle(12,12,4);for(let i=0;i<8;i++){const a=i*Math.PI/4;line(12+8*Math.cos(a),12+8*Math.sin(a),12+10*Math.cos(a),12+10*Math.sin(a));}}
 else if(name==='logout'){line(10,3,3,3,3,21,10,21);line(9,12,22,12,17,7);line(22,12,17,17);}
 else if(name==='screen'){box(2,3,20,14);line(12,17,12,22,6,22,18,22);}
 else if(name==='microphone'){round(d,9,2,6,12,3,'rgba(0,0,0,0)',color,1.7);line(5,10,5,14,8,18,16,18,19,14,19,10);line(12,18,12,22,8,22,16,22);}
 else if(name==='sound'){line(3,9,7,9,13,4,13,20,7,15,3,15,3,9);line(17,7,20,10,20,14,17,17);}
 else if(name==='pen3d'){line(3,21,5,14,17,2,22,7,10,19,3,21);line(5,14,10,19);}
 else if(['distance','area'].includes(name)){box(3,5,18,14);line(7,5,7,11);line(12,5,12,9);line(17,5,17,11);}
 else if(name==='home'){line(2,11,12,2,22,11);line(5,9,5,22,10,22,10,15,15,15,15,22,19,22,19,9);}
 else{round(d,2,6,20,13,5,'rgba(0,0,0,0)',color,1.7);line(7,10,7,16);line(4,13,10,13);circle(17,11,1);circle(19,15,1);}
 d.restore();
}
module.exports={colors,round,panel,icon};
