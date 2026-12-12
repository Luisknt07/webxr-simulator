'use strict';

// Original artwork for the simulator using common workplace sign conventions.
const {catalog, families} = require('./SafetySignCatalog.cjs');
const glyphs = require('./SafetySignGlyphs.cjs');
const COLORS = {white:'#ffffff', black:'#111820', yellow:'#ffcc00', blue:'#005eb8', green:'#00843d', red:'#d71920'};
const TYPES = catalog.map(preset => preset.label);
const canonical = text => String(text).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toUpperCase().trim();
function specification(text, kind = 1) {
  const preset = catalog[kind];
  if (preset?.symbol) return {category: preset.category, symbol: preset.symbol};
  const label=canonical(text);
  if(kind===3)return {category:'escape',symbol:'exit'};
  if(kind===4)return {category:'fire',symbol:'extinguisher'};
  const information=()=>({category:'information',symbol:/ALMAC/.test(label)?'rack':/DESPACHO/.test(label)?'pallet':'information'});
  if(kind===5)return information();
  // Older plans used only three kinds, including for exits and fire equipment.
  if(/EXTINTOR|CONTRA INCENDIO/.test(label))return {category:'fire',symbol:'extinguisher'};
  if(/^(SALIDA(?: PEATONAL| DE EMERGENCIA)?$|EVACUACION|RUTA DE EVACUACION|SALIDA ·)/.test(label))return {category:'escape',symbol:'exit'};
  if(kind===2||/^(NO OBSTRUIR|NO PASAR|PROHIBIDO|NO FUMAR|MANTENER LIBRE)/.test(label))return {category:'prohibition',symbol:/FUMAR/.test(label)?'smoking':/OBSTRUIR|LIBRE/.test(label)?'obstruction':'pedestrian'};
  if(/EPP|CASCO/.test(label))return {category:'mandatory',symbol:'helmet'};
  if(/PEATON/.test(label))return {category:'mandatory',symbol:'pedestrian'};
  if(/^(R\d|ALMAC|DESPACHO|INGRESO|ACCESO|RECEPCION|PRODUCCION|SUPERVISION|PUESTO|SALIDA )/.test(label))return information();
  if(kind===0)return {category:'mandatory',symbol:'general'};
  return {category:'warning',symbol:/CARGA|MONTACARGAS|PASO LENTO|VEHICUL/.test(label)?'forklift':'general'};
}

// Convex pieces only, so both the canvas painter and indexed WebXR batches can
// use these outlines without a triangulator or a texture for every pictogram.
function artwork(text,kind) {
  const spec=specification(text,kind),polygons=[],C=COLORS;let layer=0;
  const poly=(color,points)=>{
    const area = points.reduce((sum,[x,y],index)=>{
      const [a,b]=points[(index+1)%points.length]; return sum + x*b - y*a;
    },0);
    if (Math.abs(area)>1e-9) polygons.push({color,points:area<0?points.slice().reverse():points,layer});
  };
  const rect=(color,x,y,w,h)=>poly(color,[[x-w/2,y-h/2],[x+w/2,y-h/2],[x+w/2,y+h/2],[x-w/2,y+h/2]]);
  const circle=(color,x,y,r)=>poly(color,Array.from({length:32},(_,i)=>[x+r*Math.cos(i*Math.PI/16),y+r*Math.sin(i*Math.PI/16)]));
  const line=(color,x1,y1,x2,y2,w)=>{const d=Math.hypot(x2-x1,y2-y1),dx=-(y2-y1)/d*w/2,dy=(x2-x1)/d*w/2;poly(color,[[x1+dx,y1+dy],[x1-dx,y1-dy],[x2-dx,y2-dy],[x2+dx,y2+dy]]);};
  const background=spec.category==='escape'?C.green:spec.category==='fire'?C.red:C.white;
  rect(C.black,0,0,1.36,.50);layer=1;rect(background,0,0,1.342,.482);layer=2;
  const x=-.46;
  let ink=['escape','fire','mandatory'].includes(spec.category)?C.white:C.black, iconBackground=background;
  if(spec.category==='warning'){
    poly(C.black,[[x-.19,-.165],[x+.19,-.165],[x,.175]]);
    layer=3;
    poly(C.yellow,[[x-.156,-.145],[x+.156,-.145],[x,.138]]);
    iconBackground=C.yellow;
  }else if(spec.category==='mandatory'){circle(C.blue,x,0,.174);iconBackground=C.blue;}
  else if(spec.category==='prohibition'){circle(C.red,x,0,.174);layer=3;circle(C.white,x,0,.126);}
  else if(spec.category==='traffic'){
    if(spec.symbol==='stop'){
      const cap=.174, inset=cap*(Math.SQRT2-1);
      poly(C.red,[[x-inset,-cap],[x+inset,-cap],[x+cap,-inset],[x+cap,inset],[x+inset,cap],[x-inset,cap],[x-cap,inset],[x-cap,-inset]]);
      ink=C.white;iconBackground=C.red;
    }else if(spec.symbol==='yield'){
      poly(C.red,[[x-.19,.145],[x,-.175],[x+.19,.145]]);
      layer=3;poly(C.white,[[x-.132,.110],[x,-.114],[x+.132,.110]]);
      ink=C.red;
    }else if(spec.symbol.startsWith('speed')){
      circle(C.red,x,0,.174);layer=3;circle(C.white,x,0,.132);
    }else{
      circle(C.blue,x,0,.174);ink=C.white;iconBackground=C.blue;
    }
  }
  layer=spec.category==='warning'||spec.category==='prohibition'||spec.category==='traffic'?4:spec.category==='mandatory'?3:2;
  const symbolStart=polygons.length;
  const person=(color,cx,cy,scale=1)=>{
    const l=(a,b,c,d,w)=>line(color,cx+a*scale,cy+b*scale,cx+c*scale,cy+d*scale,w*scale);
    circle(color,cx+.018*scale,cy+.104*scale,.027*scale);
    l(.006,.065,-.016,-.015,.038);l(-.01,.042,-.067,.005,.024);l(-.067,.005,-.09,.045,.022);
    l(0,.043,.06,.005,.024);l(-.016,-.015,-.069,-.102,.031);l(-.016,-.015,.052,-.069,.032);l(.052,-.069,.073,-.118,.025);
  };
  if(spec.symbol==='pedestrian')person(ink,x,-.003,.92);
  else if(spec.symbol==='helmet'){
    circle(ink,x,0,.10);layer++;rect(iconBackground,x,-.065,.23,.10);layer++;rect(ink,x,-.022,.25,.026);rect(ink,x,.077,.035,.09);
  }else if(spec.symbol==='forklift'){
    circle(ink,x-.06,-.102,.025);circle(ink,x+.07,-.102,.025);
    rect(ink,x,-.06,.17,.055);rect(ink,x+.095,-.035,.018,.17);rect(ink,x+.132,-.106,.09,.016);
    rect(ink,x-.06,-.012,.018,.08);rect(ink,x-.02,.023,.10,.014);rect(ink,x+.02,-.014,.014,.075);
    rect(ink,x+.131,-.038,.052,.05);circle(ink,x-.029,-.014,.016);
  }else if(spec.symbol==='extinguisher'){
    rect(ink,x-.027,-.035,.073,.18);rect(ink,x-.025,.075,.025,.052);rect(ink,x+.005,.102,.09,.018);
    line(ink,x+.04,.097,x+.082,.06,.018);line(ink,x+.082,.06,x+.082,-.015,.016);
    poly(ink,[[x+.06,-.062],[x+.112,-.062],[x+.10,-.01],[x+.066,-.01]]);
  }else if(spec.symbol==='exit'){
    rect(ink,x-.115,0,.018,.28);rect(ink,x-.065,.13,.10,.018);rect(ink,x-.065,-.13,.10,.018);
    person(ink,x+.035,0,.85);
  }else if(spec.symbol==='rack'){
    for(const dx of [-.12,.12])rect(ink,x+dx,0,.015,.27);
    for(const dy of [-.115,0,.115]){rect(ink,x,dy,.25,.012);if(dy<.1)for(const dx of [-.06,.06])rect(ink,x+dx,dy+.05,.085,.07);}
  }else if(spec.symbol==='pallet'){
    rect(ink,x,.01,.21,.16);rect(ink,x,-.092,.26,.018);for(const dx of [-.10,0,.10])rect(ink,x+dx,-.121,.025,.04);
  }else if(spec.symbol==='information'){
    rect(ink,x,-.033,.033,.14);circle(ink,x,.092,.022);
  }else if(spec.symbol==='obstruction'){
    rect(ink,x,-.04,.135,.11);rect(ink,x,-.107,.19,.014);rect(C.white,x+.004,-.006,.01,.035);
  }else if(spec.symbol==='smoking'){
    rect(ink,x,-.042,.16,.025);rect(ink,x+.097,-.042,.02,.025);
    line(ink,x+.08,-.005,x+.05,.034,.012);line(ink,x+.05,.034,x+.078,.07,.012);
  }else if(!glyphs.draw(spec.symbol,ink,iconBackground,x,{poly,rect,circle,line,cutout:()=>{layer++;}})){
    rect(ink,x,.004,.025,.112);circle(ink,x,-.092,.016);
  }
  if(spec.category==='warning'||spec.symbol==='forklift')polygons.slice(symbolStart).forEach(p=>{p.points=p.points.map(([px,py])=>[x+(px-x)*.74,py*.74-.032]);});
  if(spec.category==='prohibition'){layer=Math.max(5,layer+1);line(C.red,x-.113,.113,x+.113,-.113,.040);}
  return {...spec,polygons,background,textColor:background===C.white?'black':'white'};
}

function paintPolygons(drawing, polygons, project) {
  if(!drawing.beginPath||!drawing.moveTo||!drawing.lineTo||!drawing.closePath||!drawing.fill)return;
  for(const {color,points} of polygons){
    drawing.fillStyle=color;drawing.beginPath();
    points.forEach((point,i)=>{const [x,y]=project(point);if(i)drawing.lineTo(x,y);else drawing.moveTo(x,y);});
    drawing.closePath();drawing.fill();
  }
}

function paint(drawing,width,height,text,kind,{clear=true,design}={}) {
  const art=design||artwork(text,kind);
  if(clear)drawing.clearRect(0,0,width,height);
  drawing.fillStyle=art.background;drawing.fillRect(0,0,width,height);
  const scale=height/.5;
  paintPolygons(drawing,art.polygons.slice(2),([x,y])=>[(x+.68)*scale,height/2-y*scale]);
  drawing.fillStyle=COLORS[art.textColor];drawing.textAlign='center';drawing.textBaseline='middle';drawing.font='bold '+Math.round(height*.25)+'px Arial, sans-serif';
  const left=height*.8;drawing.fillText(text,left+(width-left)/2,height/2,width-left-height*.16);
  return art;
}

function paintIcon(drawing,size,kind){
  const preset=catalog[kind],art=artwork(preset?.text||'',kind),scale=size/.46;
  drawing.fillStyle=art.background;drawing.fillRect(0,0,size,size);
  paintPolygons(drawing,art.polygons.slice(2),([x,y])=>[size/2+(x+.46)*scale,size/2-y*scale]);
}

module.exports={COLORS,TYPES,catalog,families,specification,artwork,paint,paintIcon};
