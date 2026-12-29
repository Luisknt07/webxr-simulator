'use strict';

// Contact tools share the existing controller shapes and pressure curves.
// Time is recorded once at contact, never sampled again during replay.
const media={
  bristle:  {name:'Pincel',brush:'brush',mm:14,seconds:100,load:.86,wet:.45,body:.42,drag:.36},
  oil:      {name:'Óleo',brush:'oil',mm:24,seconds:600,load:.98,wet:.62,body:.87,drag:.28},
  wash:     {name:'Acuarela',brush:'brush',mm:28,seconds:85,load:.54,wet:.94,body:.08,drag:.14},
  acrylic:  {name:'Acrílico',brush:'brush',mm:18,seconds:38,load:.96,wet:.27,body:.66,drag:.24},
  graphite: {name:'Grafito',brush:'pencil',mm:3,seconds:0,load:.68,wet:0,body:.15,drag:.46},
  charcoal: {name:'Carboncillo',brush:'pencil',mm:9,seconds:0,load:.74,wet:0,body:.22,drag:.8},
  pastel:   {name:'Pastel',brush:'pencil',mm:18,seconds:0,load:.88,wet:0,body:.44,drag:.58},
  ink:      {name:'Pluma',brush:'marker',mm:4,seconds:22,load:1,wet:.15,body:.16,drag:.05},
  knife:    {name:'Espátula',brush:'oil',mm:36,seconds:600,load:1,wet:.47,body:1,drag:.56},
  sponge:   {name:'Esponja',brush:'brush',mm:40,seconds:85,load:.74,wet:.42,body:.32,drag:.75}
};
const grades={
  '4H':{mm:.6,load:.32,drag:.18},'2H':{mm:1,load:.47,drag:.31},
  HB:{mm:3,load:.68,drag:.46},'2B':{mm:4,load:.78,drag:.58},
  '4B':{mm:6,load:.87,drag:.67},'6B':{mm:8,load:.94,drag:.73},'9B':{mm:11,load:1,drag:.81}
};
function recipe(kind){
  const {load,wet,body,drag}=media[kind];
  return {kind,load,wet,body,drag,overDry:false};
}
function validate(value,stroke){
  if(!value||typeof value.kind!=='string'||!Object.hasOwn(media,value.kind)||
     !stroke.boardId||stroke.shape!=='free'||stroke.line!=='solid'||stroke.blend==='sfumato'||
     media[value.kind].brush!==stroke.brush||!Number.isSafeInteger(value.time)||value.time<0||
     typeof value.overDry!=='boolean')throw Error('Medio de pintura no válido.');
  const out={kind:value.kind,time:value.time,overDry:value.overDry};
  for(const key of ['load','wet','body','drag']){
    const n=value[key];
    if(!Number.isFinite(n)||n<0||n>1)throw Error('Ajuste de pintura no válido.');
    out[key]=Math.round(n*100)/100;
  }
  return out;
}
// Artist's RYB approximation. Remove the common neutral component before
// changing bases, so a tint with white and a shade with black stay predictable.
function convert(rgb,inverse){
  const neutral=Math.min(...rgb);
  let [r,g,b]=rgb.map(c=>c-neutral);
  const peak=Math.max(r,g,b);
  const shared=Math.min(inverse?b:r,g);
  g-=shared;
  if(inverse)b-=shared;else r-=shared;
  if(b&&g){const ratio=inverse?2:.5;b*=ratio;g*=ratio;}
  if(inverse)r+=g;else b+=g;
  g+=shared;
  const scale=peak/(Math.max(r,g,b)||1);
  return [r,g,b].map(c=>neutral+c*scale);
}
const rgb=hex=>[1,3,5].map(i=>parseInt(hex.slice(i,i+2),16));
const hex=rgb=>'#'+rgb.map(v=>Math.min(255,Math.max(0,Math.round(v))).toString(16).padStart(2,'0')).join('');
function mix(a,b,fraction){
  if(fraction<=0||a===b)return a;
  if(fraction>=1)return b;
  const x=convert(rgb(a),false),y=convert(rgb(b),false);
  const result=convert(x.map((v,i)=>v+(y[i]-v)*fraction),true);
  return hex(result);
}
module.exports={media,grades,recipe,validate,rgb,hex,mix};
