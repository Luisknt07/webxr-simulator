'use strict';
const pigments=require('./pigments.cjs');
const layers=require('./canvas-layers.cjs');

// Lengths are metres, in board coordinates or in the scene. Shape outlines are
// saved as ordinary vertices, so an older viewer can still display the drawing.
const brushes = {marker:'Marcador',pencil:'Lápiz',brush:'Pincel',oil:'Óleo',highlight:'Resaltador',spray:'Aerosol'};
const sculptTools={
  raise:['Volumen','Levanta la superficie. Repite la pasada para añadir más volumen.'],
  carve:['Tallar','Hunde el relieve siguiendo la orientación de la superficie.'],
  smooth:['Suavizar','Suaviza los cambios de forma entre vértices vecinos.'],
  grab:['Moldear','Sujeta una zona y arrastra para cambiar su silueta.'],
  restore:['Restituir','Recupera la forma original por zonas sin borrar la pintura.'],
  refine:['Refinar','Toca una vez para subdividir la zona. Luego usa Volumen o Tallar para el detalle.']
};
const lines = {solid:'Continua',dash:'Guiones',dot:'Puntos',dashdot:'Trazo y punto'};
const shapes = {free:'Libre',line:'Recta',arrow:'Flecha',rect:'Rectángulo',ellipse:'Elipse',triangle:'Triángulo',note:'Nota adhesiva'};
const colors = ['#162731','#64748b','#ffffff','#1268b5','#159dcc','#0a9589','#239866','#8eb535',
  '#f2c12e','#e97824','#e14343','#ca387a','#bd63c5','#7249bd','#3d4bb8','#88503a'];
const papers = ['#ffe382','#a1f1c5','#a9ddff','#ffb4cd','#d6baff','#ffc190'];
const tips = {marker:8,pencil:3,brush:14,oil:24,highlight:24,spray:110,eraser:14};
const blends = {normal:'Normal',multiply:'Sombras',screen:'Luces','soft-light':'Veladura',sfumato:'Difuminar'};
// Linear material channels. The original scan remains the substrate.
const finishes = {
  tint:{label:'Tinte',roughness:.74,metalness:0},
  matte:{label:'Mate',roughness:.94,metalness:0},
  satin:{label:'Satinado',roughness:.34,metalness:.04},
  metal:{label:'Metal',roughness:.28,metalness:.92},
  patina:{label:'Pátina',roughness:.65,metalness:.46}
};
// Presets initialise a brush. Store the actual values on each stroke so later
// adjustments (or updates to the presets) never change a saved sculpture.
const coatings={
  plain:{label:'Libre',hint:'Usa tu color y elige un acabado.',finish:'tint',detail:.7,relief:0,wear:0},
  gold:{label:'Oro',hint:'Dorado pulido con pequeñas marcas de batido.',color:'#edb954',finish:'metal',detail:.35,roughness:.22,metalness:.96,relief:.34,wear:.08},
  bronze:{label:'Bronce',hint:'El desgaste deja pátina verde en las zonas oscuras.',color:'#bb7b44',finish:'patina',detail:.61,roughness:.38,metalness:.85,relief:.5,wear:.68},
  glaze:{label:'Esmalte',hint:'Brillo de cerámica. Cambia el color para teñir el esmalte.',color:'#247684',finish:'satin',detail:.23,roughness:.14,metalness:.02,relief:.13,wear:0},
  stone:{label:'Piedra',hint:'Grano mineral mate con poros y vetas finas.',color:'#d7c5ae',finish:'matte',detail:.58,roughness:.87,metalness:0,relief:.72,wear:.18},
  repair:{label:'Retoque',hint:'Iguala manchas con el tono elegido. Sube Textura para recuperar la foto.',color:'#e3deda',finish:'matte',detail:.46,roughness:.79,metalness:0,relief:0,wear:0}
};
const coatingFields={detail:'Textura original',roughness:'Rugosidad',metalness:'Metalizado',relief:'Relieve',wear:'Desgaste'};
const noteSize = [.46,.29];
const clamp = (x,a,b)=>Math.max(a,Math.min(b,x));

const flexible=brush=>['brush','oil','pencil','marker','highlight'].includes(brush);
const minWidth=brush=>brush==='sculpt' ? .01 : brush==='spray'||brush==='wall' ? .001:.0002;
const maxWidth=brush=>brush==='sculpt' ? .4 : brush==='spray' ? .24 : brush==='eraser' ? .12 : .04;
const widthAt=(stroke,index)=>stroke.widths?.[index]??stroke.width;
// Project the contact across the stroke as the artist leans the tool.
const leanedWidth=(width,degrees=0,brush)=>Math.max(minWidth(brush),Math.round(width*Math.cos(degrees*Math.PI/180)*10000)/10000);
// Normal component of the load. Retain a fine line at grazing angles.
function tipLoad(pressure,cosine=1){
  return clamp(pressure,0,1)*(.22+.78*clamp(cosine,0,1));
}
function footprint(brush,p){
  if(p==null||!flexible(brush))return 1;
  return brush==='pencil' ? .18+.82*p : .045+.955*p**.88;
}

function adjustedTip(brush,width,angle,key){
  const angles=[0,30,45,60,75];
  if(key===0||key===5)return {width:(brush==='wall'?12:tips[brush])/1000,angle:0};
  if(key===3||key===4){
    const i=clamp(angles.indexOf(angle)+(key===3?1:-1),0,angles.length-1);
    return {width,angle:angles[i]};
  }
  const n=Math.round(width*10000);
  const step=n<=20&&brush!=='wall'?2:Math.max(10,Math.round(n*(key===1 ? .02:.025))*10);
  return {width:clamp((n+(key===1?-step:step))/10000,minWidth(brush),maxWidth(brush)),angle};
}

function validate(input,out) {
  if(input.paintLayer!==undefined){
    if(!out.surface||input.sculpt||!Number.isInteger(input.paintLayer)||input.paintLayer<1||input.paintLayer>8)
      throw Error('Capa de superficie no válida.');
    out.paintLayer=input.paintLayer;
  }
  if(input.sculpt!==undefined||input.brush==='sculpt'){
    const s=input.sculpt;
    if(!s||s.version!==1||!out.surface||input.brush!=='sculpt'||typeof s.tool!=='string'||!Object.hasOwn(sculptTools,s.tool)||
      !Number.isFinite(s.strength)||s.strength<.01||s.strength>1||
      !Array.isArray(s.scale)||s.scale.length!==3||s.scale.some(n=>!Number.isFinite(n)||n<1e-6||n>1e6)||
      !Number.isSafeInteger(s.model)||s.model<0||s.model>0xffffffff||
      s.tool==='refine'&&out.points.length!==1||
      (s.tool==='grab'?(out.points.length!==1||!Array.isArray(s.drag)||s.drag.length!==3||
        s.drag.some(n=>!Number.isFinite(n))||Math.hypot(...s.drag)>out.width*.501):s.drag!==undefined)||
      ['paint','pressure','spread','widths','coating','finish','metalness','roughness','mirror','blend','mask','layerId'].some(k=>input[k]!==undefined))
      throw Error('Operación de escultura no válida.');
    out.sculpt={version:1,tool:s.tool,strength:s.strength,scale:s.scale.slice(),model:s.model};
    if(s.drag)out.sculpt.drag=s.drag.slice();
    out.brush='sculpt';out.line='solid';out.shape='free';
    return;
  }
  if(input.mirror!==undefined){
    if(input.mirror!==true||!out.boardId||input.shape==='note')throw Error('Simetría no válida.');
    out.mirror=true;
  }
  for(const key of ['roughness','metalness']){
    if(input[key]===undefined)continue;
    if(!input.finish||!Number.isFinite(input[key])||input[key]<0||input[key]>1)throw Error('Material no válido.');
    out[key]=input[key];
  }
  if(input.brush==='eraser'){
    if(!(out.boardId||out.surface)||input.shape!=='free'||input.line!=='solid'||
       !Number.isFinite(input.hardness)||input.hardness<0||input.hardness>1)
      throw Error('Borrador no válido.');
    out.hardness=input.hardness;
  }
  if(input.blend!==undefined){
    if(!out.boardId||typeof input.blend!=='string'||!Object.hasOwn(blends,input.blend)||input.brush==='eraser')
      throw Error('Mezcla no válida.');
    out.blend=input.blend;
  }
  if(input.finish!==undefined){
    if(!out.surface||typeof input.finish!=='string'||!Object.hasOwn(finishes,input.finish)||input.brush==='eraser'||
       !Number.isFinite(input.detail)||input.detail<0||input.detail>1)
      throw Error('Acabado no válido.');
    out.finish=input.finish;out.detail=input.detail;
  }
  if(input.coating!==undefined){
    const c=input.coating;
    if(!out.finish||!c||c.version!==1||typeof c.kind!=='string'||!Object.hasOwn(coatings,c.kind)||
       ![c.wear,c.relief].every(v=>Number.isFinite(v)&&v>=0&&v<=1))throw Error('Revestimiento no válido.');
    out.coating={version:1,kind:c.kind,wear:c.wear,relief:c.relief};
  }
  for (const [field,values] of [['brush',brushes],['line',lines],['shape',shapes]]) {
    if (input[field]===undefined) continue;
    if(field==='brush'&&input.brush==='eraser'){out.brush=input.brush;continue;}
    if (typeof input[field]!=='string' || !Object.hasOwn(values,input[field])) throw Error('Opción de dibujo no válida.');
    out[field]=input[field];
  }
  if (input.opacity!==undefined) {
    if (!Number.isFinite(input.opacity) || input.opacity<.1 || input.opacity>1) throw Error('Opacidad no válida.');
    out.opacity=input.opacity;
  }
  if(input.paint!==undefined)out.paint=pigments.validate(input.paint,out);
  if(input.paintOffset!==undefined){
    if(!out.paint||!Number.isFinite(input.paintOffset)||input.paintOffset<0||input.paintOffset>1e6)
      throw Error('Recorrido del pincel no válido.');
    out.paintOffset=input.paintOffset;
  }
  layers.stroke(input,out);
  if (input.phase!==undefined) {
    if (!Number.isFinite(input.phase)||input.phase<0||input.phase>1e8) throw Error('Fase de trazo no válida.');
    out.phase=input.phase;
  }
  if (input.pressure!==undefined) {
    if (!Array.isArray(input.pressure) || input.pressure.length!==out.points.length ||
        input.pressure.some(p=>!Number.isFinite(p)||p<0||p>1)) throw Error('Presión no válida.');
    out.pressure=input.pressure.map(p=>Math.round(100*p)/100);
  }
  if(input.widths!==undefined){
    if(out.shape!=='free'||!Array.isArray(input.widths)||input.widths.length!==out.points.length||
       input.widths.some(v=>!Number.isFinite(v)||v<minWidth(out.brush)||v>maxWidth(out.brush)))throw Error('Anchos de pincel no válidos.');
    out.widths=input.widths.map(v=>Math.round(v*10000)/10000);
  }
  if(input.spread!==undefined){
    if(out.brush!=='spray'||!Array.isArray(input.spread)||input.spread.length!==out.points.length||
       input.spread.some((v,i)=>!Number.isFinite(v)||v<.05||v>1.75||v*widthAt(out,i)>.2405))throw Error('Apertura de aerosol no válida.');
    out.spread=input.spread.map(v=>Math.round(1000*v)/1000);
  }
  if (out.shape==='note') {
    if (!out.boardId || out.points.length!==1 || !out.label || typeof input.label!=='string' ||
        input.label.length>100 || /[\u0000-\u0008\u000b-\u001f]/.test(input.label)) throw Error('Escribe una nota de hasta 100 caracteres.');
    out.points=[notePoint(out.points[0])];
  }
}
function notePoint([x,y]) {
  return [clamp(x,-.96,.96),clamp(y,-.54,.54),0];
}
function insideNote(note,[x,y]) {
  const [u,v]=note.points[0];
  return Math.abs(x-u)<=noteSize[0]/2 && Math.abs(y-v)<=noteSize[1]/2;
}
function editNote(target,data,normalize) {
  if (target?.kind!=='stroke'||target.shape!=='note'||!target.boardId) throw Error('Selecciona una nota de la pizarra.');
  if (target.revision!==data.expectedRevision) throw Error('La nota cambió. Vuelve a seleccionarla.');
  const next=normalize({...target,label:data.label,color:data.color,points:[data.point]});
  return {...target,...next,revision:target.revision+1};
}
function distance(a,b) {return Math.hypot(a[0]-b[0],a[1]-b[1],a[2]-b[2]);}
function mix(a,b,t) {return a.map((v,i)=>v+(b[i]-v)*t);}

// For spatial figures use the camera axes at the start of the gesture. An XR
// depth change is included in the second axis, keeping the diagonal exact.
function outline(shape,a,b,right=[1,0,0],up=[0,1,0]) {
  const length=distance(a,b);
  if(length<.0002) return [a];
  if(shape==='line')return [a,b];
  const d=b.map((n,i)=>n-a[i]), dot=u=>u.reduce((n,v,i)=>n+v*d[i],0);
  if(shape==='arrow') {
    const x=dot(right), y=dot(up), n=Math.hypot(x,y);
    const scale=Math.min(.11,length*.32), root=mix(b,a,scale/length);
    const wing=k=>root.map((v,i)=>v+k*scale*.52*(n>1e-6?(x*up[i]-y*right[i])/n:right[i]));
    return [a,b,wing(1),b,wing(-1)];
  }
  const x=dot(right), u=right.map(v=>v*x),v=d.map((val,i)=>val-u[i]);
  const at=(s,t)=>a.map((val,i)=>val+s*u[i]+t*v[i]);
  if(Math.abs(x)<.0002||Math.hypot(...v)<.0002)return [a,b];
  if(shape==='rect') return [a,at(1,0),b,at(0,1),a];
  if(shape==='triangle') return [at(.5,0),b,at(0,1),at(.5,0)];
  if(shape==='ellipse') {
    const count=clamp(Math.ceil(length*60),32,96);
    return Array.from({length:count+1},(_,i)=>at(.5+.5*Math.cos(2*Math.PI*i/count),.5+.5*Math.sin(2*Math.PI*i/count)));
  }
  return [a,b];
}

module.exports={blends,finishes,adjustedTip,widthAt,leanedWidth,maxWidth,flexible,tipLoad,footprint,brushes,lines,shapes,colors,papers,tips,noteSize,validate,notePoint,insideNote,editNote,outline,distance,mix};
module.exports.minWidth=minWidth;
module.exports.pigments=pigments;
module.exports.layers=layers;
module.exports.coatings=coatings;
module.exports.coatingFields=coatingFields;
module.exports.sculptTools=sculptTools;
