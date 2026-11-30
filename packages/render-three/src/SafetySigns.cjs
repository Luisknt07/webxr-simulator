'use strict';

// Original vector artwork, following the shape/colour conventions illustrated
// by HSE: https://www.hse.gov.uk/workplacetransport/safetysigns/
// Screen colours and simplified pictograms are a simulation, not certified signs.
const COLORS = {white:'#ffffff', black:'#111820', yellow:'#ffcc00', blue:'#005eb8', green:'#00843d', red:'#d71920'};
const TYPES = ['Obligación · azul', 'Advertencia · amarillo', 'Prohibición · rojo', 'Evacuación · verde', 'Incendios · rojo', 'Información · blanco'];
const canonical = text => String(text).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toUpperCase().trim();
function specification(text, kind = 1) {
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
  const poly=(color,points)=>polygons.push({color,points,layer});
  const rect=(color,x,y,w,h)=>poly(color,[[x-w/2,y-h/2],[x+w/2,y-h/2],[x+w/2,y+h/2],[x-w/2,y+h/2]]);
  const circle=(color,x,y,r)=>poly(color,Array.from({length:32},(_,i)=>[x+r*Math.cos(i*Math.PI/16),y+r*Math.sin(i*Math.PI/16)]));
  const line=(color,x1,y1,x2,y2,w)=>{const d=Math.hypot(x2-x1,y2-y1),dx=-(y2-y1)/d*w/2,dy=(x2-x1)/d*w/2;poly(color,[[x1+dx,y1+dy],[x1-dx,y1-dy],[x2-dx,y2-dy],[x2+dx,y2+dy]]);};
  const background=spec.category==='escape'?C.green:spec.category==='fire'?C.red:C.white;
  rect(C.black,0,0,1.36,.50);layer=1;rect(background,0,0,1.342,.482);layer=2;
  const x=-.46,ink=['escape','fire','mandatory'].includes(spec.category)?C.white:C.black;
  if(spec.category==='warning'){
    poly(C.black,[[x-.19,-.165],[x+.19,-.165],[x,.175]]);
    layer=3;
    poly(C.yellow,[[x-.156,-.145],[x+.156,-.145],[x,.138]]);
  }else if(spec.category==='mandatory')circle(C.blue,x,0,.174);
  else if(spec.category==='prohibition'){circle(C.red,x,0,.174);layer=3;circle(C.white,x,0,.126);}
  layer=spec.category==='warning'||spec.category==='prohibition'?4:spec.category==='mandatory'?3:2;
  const symbolStart=polygons.length;
  const person=(color,cx,cy,scale=1)=>{
    const l=(a,b,c,d,w)=>line(color,cx+a*scale,cy+b*scale,cx+c*scale,cy+d*scale,w*scale);
    circle(color,cx+.018*scale,cy+.104*scale,.027*scale);
    l(.006,.065,-.016,-.015,.038);l(-.01,.042,-.067,.005,.024);l(-.067,.005,-.09,.045,.022);
    l(0,.043,.06,.005,.024);l(-.016,-.015,-.069,-.102,.031);l(-.016,-.015,.052,-.069,.032);l(.052,-.069,.073,-.118,.025);
  };
  if(spec.symbol==='pedestrian')person(ink,x,-.003,.92);
  else if(spec.symbol==='helmet'){
    circle(ink,x,0,.10);layer=4;rect(C.blue,x,-.065,.23,.10);layer=5;rect(ink,x,-.022,.25,.026);rect(ink,x,.077,.035,.09);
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
  }else{rect(ink,x,.004,.025,.112);circle(ink,x,-.092,.016);}
  if(spec.symbol==='forklift')polygons.slice(symbolStart).forEach(p=>{p.points=p.points.map(([px,py])=>[x+(px-x)*.74,py*.74-.032]);});
  if(spec.category==='prohibition'){layer=5;line(C.red,x-.113,.113,x+.113,-.113,.040);}
  return {...spec,polygons,textColor:background===C.white?'black':'white'};
}

function paint(drawing,width,height,text,kind) {
  const art=artwork(text,kind),background=art.category==='escape'?COLORS.green:art.category==='fire'?COLORS.red:COLORS.white;
  drawing.clearRect(0,0,width,height);drawing.fillStyle=background;drawing.fillRect(0,0,width,height);
  if(drawing.beginPath&&drawing.moveTo&&drawing.lineTo&&drawing.closePath&&drawing.fill){
    const scale=height/.5;
    // Keep the icon square even when a doorway's sign is unusually wide.
    art.polygons.slice(2).forEach(({color,points})=>{drawing.fillStyle=color;drawing.beginPath();points.forEach(([x,y],i)=>{const px=(x+.68)*scale,py=height/2-y*scale;i?drawing.lineTo(px,py):drawing.moveTo(px,py);});drawing.closePath();drawing.fill();});
  }
  drawing.fillStyle=COLORS[art.textColor];drawing.textAlign='center';drawing.textBaseline='middle';drawing.font='bold '+Math.round(height*.25)+'px Arial, sans-serif';
  const left=height*.8;drawing.fillText(text,left+(width-left)/2,height/2,width-left-height*.16);
  return art;
}
module.exports={COLORS,TYPES,specification,artwork,paint};
