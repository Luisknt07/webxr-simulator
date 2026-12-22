'use strict';
// Dimension checks are made on camera rays in the leveled reconstruction,
// never on the visual Gaussian ellipsoids or a screen-space depth estimate.
const minimum=20,maxLines=96,maxMarks=1600;
const limits={minViews:3,minAngle:3,maxErrorPx:2.5};
function check(ok,message){if(!ok)throw Error(message);}
const number=(v,min,max)=>Number.isFinite(v)&&v>=min&&v<=max;
const id=v=>typeof v==='string'&&/^[A-Za-z0-9][A-Za-z0-9_-]{0,23}$/.test(v);
function label(v,max=60){
  check(typeof v==='string'&&v.trim()&&v.length<=max&&!/[\x00-\x1f]/.test(v),'Revisa los nombres y las observaciones.');
  return v.trim();
}
// A field session is registered once before images arrive. Legacy numeric
// receipts remain readable without disclosing site or operator details.
function register(raw){
  const spec=plan(raw);
  if(spec.source==='field'){
    check(spec.field,'Completa la ficha de campo antes de procesar.');
    check(spec.field.resolutionMm<=spec.toleranceMm,'La resolución del instrumento supera la tolerancia elegida.');
  }
  return spec;
}
function fieldData(raw){
  const {date,resolutionMm}=raw||{};
  check(typeof date==='string'&&/^\d{4}-\d\d-\d\d$/.test(date)&&Number.isFinite(Date.parse(date))&&
    new Date(date).toISOString().slice(0,10)===date,'Indica una fecha válida para la visita.');
  check(number(resolutionMm,.0001,10000),'Indica la resolución del instrumento en milímetros.');
  for(const k of ['place','device','instrument','operator','conditions'])
    check(typeof raw[k]==='string'&&raw[k].trim(),'Completa el lugar, operador, equipo, instrumento y condiciones de campo.');
  return {place:label(raw.place),operator:label(raw.operator),device:label(raw.device),instrument:label(raw.instrument),
    conditions:label(raw.conditions,240),date,resolutionMm};
}
function plan(raw){
  check(raw&&['interior','exterior'].includes(raw.site)&&['trial','field'].includes(raw.source),'Indica el entorno y el origen de los datos.');
  const {site,source,toleranceMm,lines}=raw;
  check(number(toleranceMm,.01,10000),'Fija la tolerancia en milímetros antes de procesar.');
  check(Array.isArray(lines)&&lines.length<=maxLines,'Se admiten hasta '+maxLines+' distancias.');
  const roles=new Map(),pairs=new Set();
  let fit=0;
  const rows=Array.from(lines,(line,i)=>{
    const {role,a,b,meters,zone}=line||{};
    check(['fit','check'].includes(role)&&id(a)&&id(b)&&a!==b&&number(meters,.001,100000),
      'Revisa los extremos y la distancia en metros de la fila '+(i+1)+'.');
    for(const k of [a,b]){
      check(k===k.toUpperCase(),'Usa mayúsculas para los identificadores de punto.');
      check(!roles.has(k)||roles.get(k)===role,'El punto '+k+' no puede servir para ajustar y comprobar.');
      roles.set(k,role);
    }
    const key=[a,b].sort().join('/');
    check(!pairs.has(key),'Distancia repetida entre '+a+' y '+b+'.');
    pairs.add(key);if(role==='fit')fit++;
    return {role,a,b,meters,zone:label(zone,48)};
  });
  check(fit>=3&&rows.length-fit>=minimum,'Reserva al menos 3 distancias de ajuste y 20 de control.');
  return {name:label(raw.name),site,source,toleranceMm,lines:rows,...(raw.field!==undefined?{field:fieldData(raw.field)}:{})};
}
function parseSheet(text){
  check(typeof text==='string'&&text.length<=24000,'La tabla de distancias es demasiado larga.');
  const rows=text.trim().split(/\r?\n/).filter(row=>row.trim());
  if(/^uso[;\t]/i.test(rows[0]))rows.shift();
  return rows.map((row,i)=>{
    const parts=row.split(/[;\t]/).map(v=>v.trim());
    const [role,a,b,value,zone]=parts;
    check(parts.length===5&&/^(ajuste|control)$/i.test(role)&&/^\d+(?:[.,]\d+)?$/.test(value),
      'Fila '+(i+1)+' · Usa ajuste o control, dos puntos, metros y zona. Separa las columnas con punto y coma.');
    return {role:role.toLowerCase()==='ajuste'?'fit':'check',a:a.toUpperCase(),b:b.toUpperCase(),meters:Number(value.replace(',','.')),zone};
  });
}
const sub=(a,b)=>a.map((x,i)=>x-b[i]);
const dot=(a,b)=>a.reduce((s,x,i)=>s+x*b[i],0);
const length=a=>Math.hypot(...a);
const unit=a=>{const n=length(a);return a.map(x=>x/n);};
function ray(c,x,y){
  let u,v,w;
  if(c.projection==='sphere'){
    const lon=2*Math.PI*(x/c.width-.5),lat=Math.PI*(.5-y/c.height);
    u=Math.cos(lat)*Math.sin(lon);v=Math.sin(lat);w=Math.cos(lat)*Math.cos(lon);
  }else{
    const [fx,fy,cx,cy]=c.intrinsics;
    u=(x-cx)/fx;v=(cy-y)/fy;w=1;
  }
  return unit(c.right.map((r,i)=>u*r+v*c.up[i]+w*c.forward[i]));
}
function residual(c,p,mark,d){
  const v=sub(p,c.eye),z=dot(v,c.forward);
  if(dot(v,d)<=1e-9)return Infinity;
  if(c.projection==='sphere'){
    // Angular residual expressed in equatorial pixels also works at the
    // longitude seam and near the poles.
    return Math.acos(Math.min(1,dot(unit(v),d)))*c.width/(2*Math.PI);
  }
  if(z<=1e-9)return Infinity;
  const [fx,fy,cx,cy]=c.intrinsics;
  return Math.hypot(cx+fx*dot(v,c.right)/z-mark.x,cy-fy*dot(v,c.up)/z-mark.y);
}
function triangulate(rows){
  const info={views:rows.length};
  if(rows.length<limits.minViews)return {...info,reason:'Faltan vistas'};
  const origins=[];
  for(const {c} of rows)if(!origins.some(p=>length(sub(p,c.eye))<1e-7))origins.push(c.eye);
  if(origins.length<limits.minViews)return {...info,reason:'Cámaras coincidentes'};
  const a=Array.from({length:3},()=>[0,0,0,0]);
  let angle=0;
  // Minimize the sum of squared perpendicular distances to the rays.
  for(const [i,{d,c}] of rows.entries()){
    for(let j=0;j<i;j++)angle=Math.max(angle,Math.acos(Math.min(1,Math.abs(dot(d,rows[j].d))))*180/Math.PI);
    for(let r=0;r<3;r++)for(let j=0;j<3;j++){
      const m=Number(r===j)-d[r]*d[j];
      a[r][j]+=m;a[r][3]+=m*c.eye[j];
    }
  }
  info.angle=angle;
  if(angle<limits.minAngle)return {...info,reason:'Poca separación angular'};
  for(let j=0;j<3;j++){
    let k=j;
    for(let i=j+1;i<3;i++)if(Math.abs(a[i][j])>Math.abs(a[k][j]))k=i;
    if(Math.abs(a[k][j])<1e-10)return {...info,reason:'Geometría degenerada'};
    [a[k],a[j]]=[a[j],a[k]];
    const pivot=a[j][j];
    for(let i=j;i<4;i++)a[j][i]/=pivot;
    for(let r=0;r<3;r++)if(r!==j){
      const f=a[r][j];for(let i=j;i<4;i++)a[r][i]-=f*a[j][i];
    }
  }
  const point=a.map(row=>row[3]);
  let worst=0;
  for(const {c,d,mark} of rows){
    const err=residual(c,point,mark,d);
    if(!Number.isFinite(err))return {...info,reason:'Punto detrás de la cámara',frame:c.index};
    if(err>worst){worst=err;info.frame=c.index;}
  }
  info.errorPx=worst;
  if(worst>limits.maxErrorPx)return {...info,reason:'Revisar puntería'};
  return {...info,point};
}
function median(xs){
  const a=xs.slice().sort((x,y)=>x-y),h=Math.floor(a.length/2);
  return a.length%2?a[h]:(a[h-1]+a[h])/2;
}
function statistics(rows){
  const errors=rows.filter(r=>r.errorMm!=null).map(r=>r.errorMm);
  const n=errors.length,values=errors.map(Math.abs).sort((a,b)=>a-b);
  return {planned:rows.length,count:n,missing:rows.length-n,over:rows.filter(r=>r.within===false).length,
    ...(n?{medianMm:median(values),p95Mm:values[Math.ceil(.95*n)-1],maxMm:values[n-1],
      biasMm:errors.reduce((a,b)=>a+b,0)/n,rmseMm:Math.hypot(...errors)/Math.sqrt(n)}:{})};
}
// Distribution is advisory. Axis names describe the reconstruction frame.
// A target with an unresolved alias or a poor camera baseline never counts.
function distribution(rows,byId){
  const axes=[0,0,0],heights=[],distances=[];
  for(const r of rows)if(r.model>0){
    const a=byId.get(r.a).point,b=byId.get(r.b).point;
    const spans=sub(a,b).map(Math.abs);
    axes[spans.indexOf(Math.max(...spans))]++;
    heights.push(a[1],b[1]);distances.push(r.model);
  }
  const extent=values=>values.length?[Math.min(...values),Math.max(...values)]:null;
  return {axes,heights:extent(heights),lengths:extent(distances)};
}
function locate(spec,poses,raw,coverage={}){
  const frames=new Map(poses.map(c=>[c.index,c]));
  check(frames.size===poses.length,'Una cámara aparece más de una vez en el registro.');
  const points=new Map(spec.lines.flatMap(l=>[l.a,l.b]).map(k=>[k,[]]));
  check(raw&&Array.isArray(raw.marks)&&raw.marks.length<=maxMarks,'Revisa las marcas de las imágenes.');
  check(Array.isArray(raw.issues)&&raw.issues.length<=96&&typeof raw.inspected==='boolean','Revisa la inspección de superficies.');
  const issues=Array.from(raw.issues,v=>{
    check(v&&['hole','distortion','estimated','resolved'].includes(v.kind)&&frames.has(v.index),'Revisa el hallazgo y su cámara.');
    return {zone:label(v.zone,48),kind:v.kind,index:v.index,note:label(v.note,320)};
  });
  const marks=Array.from(raw.marks,row=>{
    const {id,index,x,y}=row||{},c=frames.get(index),list=points.get(id);
    check(c&&list&&number(x,0,c.width)&&x<c.width&&number(y,0,c.height)&&y<c.height,'Marca fuera de la foto o referencia desconocida.');
    check(!list.some(r=>r.c===c),'Solo se admite una marca por punto y cámara.');
    const mark={id,index,x,y};
    list.push({c,d:ray(c,x,y),mark});
    return mark;
  });
  const targets=Array.from(points,([id,rows])=>({id,...triangulate(rows)}));
  // Prevent two names for one physical target from contaminating holdouts.
  const byId=new Map(targets.map(t=>[t.id,t]));
  const anchors=new Set(spec.lines.filter(l=>l.role==='fit').flatMap(l=>[l.a,l.b]));
  for(const [i,t] of targets.entries())if(t.point)for(let j=0;j<i;j++){
    const other=targets[j];
    if(other.point&&length(sub(t.point,other.point))<1e-7){
      if(anchors.has(t.id)===anchors.has(other.id))t.reason=other.reason='Puntos coincidentes';
      else (anchors.has(t.id)?other:t).reason='Coincide con el ajuste';
    }
  }
  const rows=spec.lines.map(l=>{
    const a=byId.get(l.a),b=byId.get(l.b);
    if(a.reason||b.reason)return {...l,missing:[a,b].filter(v=>v.reason).map(v=>v.id)};
    return {...l,model:length(sub(a.point,b.point))};
  });
  const pending=!raw.inspected||issues.some(i=>i.kind!=='resolved')||!!coverage.missing?.length||!!coverage.weak?.length;
  const spread={};
  for(const role of ['fit','check'])spread[role]=distribution(rows.filter(r=>r.role===role),byId);
  return {plan:spec,marks,inspected:raw.inspected,issues,coverage,targets,rows,pending,spread};
}
function review(input,poses,raw,coverage){
  const r=locate(plan(input),poses,raw,coverage);
  return {...r,...metrics(r.plan,r.rows,r.pending)};
}

function metrics(spec,rows,pending){
  const fit=rows.filter(r=>r.role==='fit'),controls=rows.filter(r=>r.role==='check');
  // Lock the scale to the registered fit distances. Never drop bad
  // control rows and never use a control residual to improve the fit.
  const ratio=fit.every(r=>r.model>0)?median(fit.map(r=>r.meters/r.model)):null;
  const scale=number(ratio,1e-6,1e6)?ratio:null;
  if(scale)for(const row of rows)if(row.model){
    row.measured=row.model*scale;
    row.errorMm=(row.measured-row.meters)*1000;
    row.within=Math.abs(row.errorMm)<=spec.toleranceMm+1e-7;
  }
  const adjustment=statistics(fit),validation=statistics(controls);
  const zones=Array.from(new Set(controls.map(v=>v.zone)),zone=>({zone,...statistics(controls.filter(v=>v.zone===zone))}));
  const result=!scale||validation.missing?'incomplete':adjustment.over||validation.over?'outside':
    pending?'review':spec.source==='field'?'passed':'trial';
  return {scale,adjustment,validation,zones,result};
}

// Store only numerical pairs in the scene. Photos, observations and field
// notes stay private. Recompute the scale and status on every project load.
function receipt(raw){
  const {id,revision,site,source,toleranceMm,pending,pairs}=raw||{};
  check(typeof id==='string'&&/^[a-f0-9-]{36}$/.test(id)&&Number.isSafeInteger(revision)&&revision>0&&
    ['interior','exterior'].includes(site)&&['trial','field'].includes(source)&&number(toleranceMm,.01,10000)&&
    typeof pending==='boolean'&&Array.isArray(pairs)&&pairs.length<=maxLines,'Registro dimensional no válido.');
  const rows=Array.from(pairs,p=>{
    check(Array.isArray(p)&&p.length===3&&['fit','check'].includes(p[0])&&number(p[1],.001,100000)&&
      (p[2]===null||number(p[2],1e-12,1e12)),'Par dimensional no válido.');
    return {role:p[0],meters:p[1],model:p[2]};
  });
  const {scale,adjustment,validation,result}=metrics({source,toleranceMm},rows,pending);
  check(adjustment.planned>=3&&validation.planned>=minimum,'Registro dimensional incompleto.');
  const out={id,revision,site,source,toleranceMm,pending,pairs:pairs.map(p=>p.slice()),result,scale,validation};
  if(raw.geometry!==undefined){
    check(typeof raw.geometry==='string'&&/^[a-f0-9]{64}$/.test(raw.geometry),'Huella del modelo no válida.');
    out.geometry=raw.geometry;
    if(raw.asset!==undefined)out.asset=label(raw.asset,200);
    if(raw.changed===true){out.changed=true;out.result='changed';}
  }
  return out;
}

const states={changed:'Geometría modificada · Repetir el control',incomplete:'Mediciones incompletas',outside:'Fuera de tolerancia',review:'Revisión pendiente',
  trial:'Ensayo sin validación física',passed:'Dentro de tolerancia'};
module.exports={plan,register,parseSheet,locate,review,receipt,statistics,states,limits,minimum,maxLines,maxMarks};
