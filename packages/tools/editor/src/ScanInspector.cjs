'use strict';
const {ply,plyHeader}=require('../../../render-three/workers/PointCloudReader.mjs');
const {viewport,download}=require('../../../scene-capture/CaptureSurface.cjs');
const diff=(a,b)=>a.map((x,i)=>x-b[i]);
const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
const unit=a=>a.map(x=>x/Math.hypot(...a));
const clamp=x=>Math.max(-1,Math.min(1,x));
const format=x=>x.toLocaleString('es-EC',{maximumFractionDigits:4});
const names='ABCD';

// Establish an object frame independent of the camera roll and room axes.
// AB defines width, C the plane of the face and D the opposite face.
function measure(points){
  const [a,b,c,d]=points;
  if(!b)return {};
  const ab=diff(b,a),width=Math.hypot(...ab);
  if(width<1e-8)return {invalid:'Elige dos puntos separados.'};
  if(!c)return {width};
  const axis=unit(ab),ac=diff(c,a),bc=diff(c,b),length=Math.hypot(...bc);
  if(length<1e-8)return {width,invalid:'Elige otro punto C.'};
  const angle=Math.acos(clamp(-dot(axis,bc)/length))*180/Math.PI;
  const h=ac.map((v,i)=>v-dot(axis,ac)*axis[i]),height=Math.hypot(...h);
  if(height<1e-8||height<.03*Math.hypot(...ac))return {width,length,angle,invalid:'C debe quedar fuera de la línea AB.'};
  const result={width,height,length,angle};
  if(d){
    const y=unit(h),[u,v,w]=axis;
    const normal=[v*y[2]-w*y[1],w*y[0]-u*y[2],u*y[1]-v*y[0]];
    result.depth=Math.abs(dot(diff(d,a),normal));
  }
  return result;
}

function project(p,c){
  const v=diff(p,c.eye),z=dot(v,c.forward);
  const [fx,fy,cx,cy]=c.intrinsics;
  if(z<=1e-8)return;
  return [cx+fx*dot(v,c.right)/z,cy-fy*dot(v,c.up)/z,z];
}
function pointAt(data,id){
  return data.center.map((v,i)=>v+data.position[id*3+i]*data.span);
}

// One front-most vertex per preview pixel. Keep its original 3D position for
// picking, even if the viewport is resized, zoomed or shown in false color.
function raster(data,c,limit){
  const scale=Math.min(1,limit/Math.max(c.width,c.height));
  const width=Math.ceil(c.width*scale),height=Math.ceil(c.height*scale);
  const ids=new Int32Array(width*height).fill(-1),z=new Float32Array(ids.length).fill(Infinity);
  const imageXY=new Float32Array(data.position.length/3*2);
  const {position:p,span,center}=data,offset=diff(center,c.eye);
  const [fx,fy,cx,cy]=c.intrinsics,r=c.right,u=c.up,f=c.forward;
  for(let i=0;i<p.length;i+=3){
    const x=p[i]*span+offset[0],y=p[i+1]*span+offset[1],v=p[i+2]*span+offset[2];
    const depth=f[0]*x+f[1]*y+f[2]*v;
    if(depth<=1e-8)continue;
    const px=cx+fx*(r[0]*x+r[1]*y+r[2]*v)/depth,py=cy-fy*(u[0]*x+u[1]*y+u[2]*v)/depth;
    if(px<0||py<0||px>=c.width||py>=c.height)continue;
    const col=Math.floor(px*scale),row=Math.floor(py*scale);
    const j=col+row*width;
    if(depth<z[j]){
      const id=i/3;ids[j]=id;z[j]=depth;
      imageXY[2*id]=px;imageXY[2*id+1]=py;
    }
  }
  const visible=[];
  for(let i=0;i<ids.length;i++)if(ids[i]>=0)visible.push(i);
  const ranges=Float32Array.from(visible,i=>z[i]).sort();
  return {width,height,ids,z,visible,imageXY,scale,near:ranges[Math.floor(ranges.length*.02)],far:ranges[Math.floor(ranges.length*.98)]};
}
function nearest(map,x,y,zoom){
  const {width,height,scale,ids}=map;
  const px=x*scale,py=y*scale,r=Math.max(1,Math.min(24,14*scale/zoom));
  let winner=-1,best=Infinity;
  for(let j=Math.max(0,Math.floor(py-r));j<=Math.min(height-1,py+r);j++){
    for(let i=Math.max(0,Math.floor(px-r));i<=Math.min(width-1,px+r);i++){
      const id=ids[j*width+i];
      if(id<0)continue;
      const d=(x-map.imageXY[2*id])**2+(y-map.imageXY[2*id+1])**2;
      if(d<best&&d*zoom*zoom<=14*14){best=d;winner=id;}
    }
  }
  return winner;
}

async function csv(blob,signal,scale,progress){
  const info=plyHeader(new Uint8Array(await blob.slice(0,65536).arrayBuffer()));
  const {start,count,width,fields}=info;
  if(info.format!=='binary_little_endian'||width!==15||fields.map(k=>k.key).join()!=='x,y,z,red,green,blue'||
    blob.size!==start+width*count)throw Error('La nube no coincide con el formato de escáner.');
  const parts=['id,x_u,y_u,z_u,r,g,b'+(scale?',x_m,y_m,z_m':'')+'\n'];
  for(let i=0;i<count;i+=8192){
    signal.throwIfAborted();
    const chunk=new DataView(await blob.slice(start+i*width,start+(i+8192)*width).arrayBuffer());
    const rows=[];
    for(let k=0;k<chunk.byteLength;k+=width){
      const x=chunk.getFloat32(k,true),y=chunk.getFloat32(k+4,true),z=chunk.getFloat32(k+8,true);
      rows.push([i+k/width,x,y,z,chunk.getUint8(k+12),chunk.getUint8(k+13),chunk.getUint8(k+14),
        ...(scale?[x*scale,y*scale,z*scale]:[])].join(','));
    }
    parts.push(new Blob([rows.join('\n')+'\n']));
    progress(Math.min(count,i+8192),count);
  }
  signal.throwIfAborted();
  return new Blob(parts,{type:'text/csv'});
}

function open({node,button,select,job,client,check,identity,endpoint}){
  const dialog=node('dialog',undefined,document.body);dialog.className='st-survey st-scan-measure';
  dialog.setAttribute('aria-label','Medición del escaneo');
  const header=node('header',undefined,dialog),heading=node('div',undefined,header);
  node('strong','Profundidad y dimensiones',heading);
  const note=node('small','Leyendo posiciones…',heading);
  button(header,'Cerrar',close);
  const main=node('main',undefined,dialog),controls=node('div',undefined,main);
  const camera=select(controls,'Vista',[]);camera.name='depth-camera';
  for(const [text,step] of [['‹',-1],['›',1]]){
    button(controls,text,()=>{
      camera.selectedIndex=(camera.selectedIndex+step+record.poses.length)%record.poses.length;
      loadView();
    }).setAttribute('aria-label',step<0?'Vista anterior':'Vista siguiente');
  }
  for(const [text,step] of [['−',.5],['+',2],['Ajustar',0]])button(controls,text,()=>view.zoom(step));
  const surface=node('section',undefined,main),canvas=node('canvas',undefined,surface);
  canvas.setAttribute('aria-label','Puntos con profundidad reconstruida');
  const hint=node('small','',main);
  const aside=node('aside',undefined,dialog);
  const palette=select(aside,'Visualización',[{value:'distance',label:'Profundidad · cerca → lejos'},
    {value:'rgb',label:'Color de la superficie'},{value:'photo',label:'Foto y puntos'}],'distance');
  palette.name='depth-palette';
  const legend=node('div',undefined,aside);legend.className='depth-scale';
  const orientation=node('small','',aside),summary=node('section',undefined,aside);summary.className='st-survey-report';
  const guide=node('p','',aside);
  const edit=node('div',undefined,aside);edit.className='st-survey-actions';
  const undo=button(edit,'Deshacer',()=>{marks.pop();update();});
  const clear=button(edit,'Nueva cota',()=>{marks=[];update();});
  const reference=node('details',undefined,aside);
  node('summary','Escala orientativa',reference);
  const known=node('input',undefined,node('label','Distancia real entre A y B · m',reference));
  Object.assign(known,{type:'number',min:.001,max:100000,step:'any',name:'depth-reference'});
  const apply=button(reference,'Tomar AB como referencia',()=>{
    const meters=known.valueAsNumber,w=measure(marks.map(m=>m.xyz)).width;
    if(!w||!Number.isFinite(meters)||meters<.001||meters>100000){message.textContent='Marca A y B e introduce la distancia medida en metros.';return;}
    estimate={meters,scale:meters/w,points:marks.slice(0,2)};update();
  });
  button(reference,'Quitar referencia',()=>{estimate=null;known.value='';update();});
  node('small','Esta referencia solo convierte las lecturas de esta ventana. La validación física se realiza en Control dimensional.',reference);
  const list=node('details',undefined,aside);
  node('summary','Coordenadas y distancia a la cámara',list);
  const positions=node('div',undefined,list);
  const footer=node('footer',undefined,dialog),message=node('span','Cargando la nube…',footer);
  message.setAttribute('role','status');
  const table=button(footer,'Puntos CSV',saveCSV);
  const save=button(footer,'Medición JSON',saveReport);save.className='primary';
  const controller=new AbortController(),path=endpoint+'/'+job.id;
  const layer=document.createElement('canvas'),ctx=layer.getContext('2d');
  const view=viewport(canvas,draw,pick);
  let record,data,source,current,map,photo,marks=[],estimate,validated,photoRequest,closed=false;
  main.inert=aside.inert=table.disabled=save.disabled=true;
  function close(){
    if(closed)return;
    closed=true;controller.abort();photoRequest?.abort();photo?.close();view.disconnect();
    layer.width=canvas.width=1;
    record=data=source=photo=map=null;
    dialog.close();dialog.remove();
  }
  const factor=()=>validated||estimate?.scale||1;
  const distance=n=>format(n*factor())+(validated||estimate?' m':' u');
  const units=()=>validated?'Escala de campo · Las cotas son estimaciones':estimate?'Metros estimados · Sin validar':'Unidades de reconstrucción · Sin escala física';

  async function get(name,signal){
    const r=await fetch(client.base+path+'/'+name,{credentials:'same-origin',signal,headers:client.identityHeaders()});
    if(!r.ok)return client.responseResult(r,identity);
    return r.blob();
  }
  async function init(){
    try{
      check();
      const [info,blob]=await Promise.all([client.request('GET',path+'/geometry'),get('points',controller.signal)]);
      if(closed)return;
      check();record=info;source=blob;
      if(!record.poses?.length)throw Error('No hay cámaras calibradas disponibles.');
      const read=async(a,b)=>{
        controller.signal.throwIfAborted();
        return new Uint8Array(await blob.slice(a,b).arrayBuffer());
      };
      const cloud=await ply(read,await read(0,65536),blob.size,innerWidth<760?125000:320000,()=>{});
      if(closed)return;
      check();data=cloud;
      if(data.count!==record.stats.points)throw Error('El número de posiciones no coincide con la captura.');
      validated=record.receipt?.result==='passed'?record.receipt.scale:null;
      reference.hidden=!!validated;
      for(const c of record.poses)node('option','Foto '+(c.index+1),camera).value=c.index;
      main.inert=aside.inert=table.disabled=save.disabled=false;
      loadView();
    }catch(e){if(!closed)message.textContent=e.message;}
  }
  function loadView(){
    current=record.poses[camera.selectedIndex];
    photoRequest?.abort();photo?.close();photo=null;
    const idx=record.frames.indexOf(current.index);
    const hasPhoto=job.result.photos.some(p=>p.index===idx);
    palette.options[2].disabled=!hasPhoto;
    if(!hasPhoto&&palette.value==='photo')palette.value='distance';
    const f=current.forward;
    orientation.textContent='Rumbo local '+format(Math.atan2(f[0],-f[2])*180/Math.PI)+'° · Inclinación '+format(Math.asin(clamp(f[1]))*180/Math.PI)+'°';
    map=raster(data,current,innerWidth<760?1100:1800);
    paintLayer();view.reset(current);update();
    if(hasPhoto&&palette.value==='photo')loadPhoto(idx);
  }
  async function loadPhoto(index){
    photoRequest?.abort();const request=photoRequest=new AbortController();
    try{
      check();const next=await createImageBitmap(await get('frame-'+index,request.signal));
      if(closed||request.signal.aborted){next.close();return;}
      if(next.width!==current.width||next.height!==current.height){next.close();throw Error('La imagen no coincide con la cámara.');}
      photo?.close();photo=next;view.draw();
    }catch(e){if(!closed&&!request.signal.aborted)message.textContent=e.message;}
  }
  function paintLayer(){
    const {width,height,visible,near,far,ids,z}=map;
    layer.width=width;layer.height=height;
    const pixels=ctx.createImageData(width,height),rgba=pixels.data,rgb=data.color;
    for(const i of visible){
      const t=Math.min(1,Math.max(0,(z[i]-near)/Math.max(1e-8,far-near)));
      const id=ids[i]*3;
      for(const k of [i,i+width,i+1,i+width+1]){
        if(k>=ids.length||k!==i&&ids[k]>=0||k%width<i%width)continue;
        const j=k*4;
        if(palette.value==='rgb'){
          rgba[j]=rgb[id];rgba[j+1]=rgb[id+1];rgba[j+2]=rgb[id+2];
        }else{
          rgba[j]=255-200*Math.min(1,2*t);rgba[j+1]=205+46*(1-Math.abs(2*t-1))-90*t;rgba[j+2]=97+158*Math.min(1,2*t);
        }
        rgba[j+3]=255;
      }
    }
    ctx.putImageData(pixels,0,0);
    legend.hidden=palette.value==='rgb';
  }
  palette.onchange=()=>{
    if(palette.value==='photo'&&!photo)loadPhoto(record.frames.indexOf(current.index));
    paintLayer();view.draw();
  };
  function draw(g,c,x,y,s){
    const w=c.width*s,h=c.height*s;
    g.imageSmoothingEnabled=true;
    if(photo&&palette.value==='photo')g.drawImage(photo,x,y,w,h);
    g.imageSmoothingEnabled=s*map.scale<1;
    g.drawImage(layer,x,y,w,h);
    hint.textContent=map.visible.length.toLocaleString('es-EC')+' puntos visibles · '+Math.round(s*100)+' % · Amplía para afinar la selección.';
    let prev;
    for(const [i,mark] of marks.entries()){
      const p=project(mark.xyz,c);
      if(!p){prev=null;continue;}
      const a=x+s*p[0],b=y+s*p[1];
      g.strokeStyle='#ffdf85';g.lineWidth=2;
      if(prev){g.beginPath();g.moveTo(...prev);g.lineTo(a,b);g.stroke();}
      g.fillStyle='#0a1b28';g.beginPath();g.arc(a,b,11,0,Math.PI*2);g.fill();g.stroke();
      g.font='bold 13px system-ui';g.fillStyle='#ffdf85';g.fillText(names[i],a-4.5,b+4);
      prev=[a,b];
    }
  }
  function pick(x,y,zoom){
    if(marks.length===4){message.textContent='Pulsa Nueva cota para iniciar otra medición.';return;}
    const id=nearest(map,x,y,zoom);
    if(id<0){message.textContent='Sin puntos cercanos. Prueba en otra vista.';return;}
    const xyz=pointAt(data,id),p=project(xyz,current);
    if(!p||Math.hypot(p[0]-x,p[1]-y)*zoom>16){message.textContent='Acércate a un punto visible.';return;}
    if(marks.some(m=>m.id===id)){message.textContent='Ese punto ya está seleccionado.';return;}
    const result=measure([...marks.map(m=>m.xyz),xyz]);
    if(result.invalid){message.textContent=result.invalid;return;}
    marks.push({id,xyz,station:current.index,range:Math.hypot(...diff(xyz,current.eye)),z:p[2]});update();
  }
  function update(){
    const n=marks.length;
    note.textContent=data.count.toLocaleString('es-EC')+' posiciones · '+units();
    message.textContent=map.visible.length?'La exportación CSV incluye todas las posiciones.':'No hay puntos visibles. Cambia de vista.';
    legend.textContent=map.visible.length?distance(map.near)+'  →  '+distance(map.far):'';
    guide.textContent=['A · Marca una esquina del objeto.','B · Marca el otro extremo del ancho.',
      'C · Marca la parte superior de la misma cara para medir la altura perpendicular a AB.',
      'D · Elige un punto en la cara opuesta para medir el largo perpendicular al plano ABC. Puedes cambiar de foto.',
      'Se midieron las tres dimensiones. Exporta la cota o inicia otra.'][n];
    positions.replaceChildren();summary.replaceChildren();
    node('strong',units(),summary);
    for(const [i,m] of marks.entries()){
      const row=node('p',names[i]+' · Foto '+(m.station+1)+' · '+m.xyz.map(distance).join(' / '),positions);
      node('small','Distancia '+distance(m.range)+' · Profundidad '+distance(m.z),row);
    }
    const m=measure(marks.map(p=>p.xyz));
    if(n)node('p','Profundidad de '+names[n-1]+' en su foto · '+distance(marks[n-1].z),summary);
    if(n>=2)node('p','Ancho AB · '+distance(m.width),summary);
    if(n>=3){
      node('p','BC · '+distance(m.length)+' · Ángulo ABC '+format(m.angle)+'°',summary);
      node('p','Altura · '+distance(m.height),summary);
    }
    if(n===4)node('p','Largo · '+distance(m.depth),summary);
    apply.disabled=n<2;undo.disabled=clear.disabled=!n;view.draw();
  }
  async function saveCSV(){
    table.disabled=true;
    try{
      check();
      const out=await csv(source,controller.signal,validated,(n,total)=>{message.textContent='Exportando '+n+' / '+total;});
      if(closed)return;
      check();download(out,'posiciones-'+job.id+'.csv','text/csv');
      message.textContent='CSV listo · '+data.count.toLocaleString('es-EC')+' filas';
    }catch(e){if(!closed)message.textContent=e.message;}
    finally{table.disabled=false;}
  }
  function saveReport(){
    const raw=measure(marks.map(p=>p.xyz));
    const result=Object.fromEntries(Object.entries(raw).map(([k,v])=>[k,k==='angle'?v:v*factor()]));
    download(JSON.stringify({...record,calibration:units(),scale:factor(),reference:estimate,
      coordinateUnit:'reconstruction',measurementUnit:validated||estimate?'m':'reconstruction',angleUnit:'degrees',
      measurements:result,marks:marks.map(({id,...p},i)=>({...p,label:names[i]}))},null,2),'medicion-'+job.id+'.json');
  }
  camera.onchange=loadView;
  dialog.oncancel=e=>{e.preventDefault();close();};dialog.onkeydown=e=>e.stopPropagation();
  dialog.showModal();void init();
  return close;
}
module.exports={open,measure,project,raster,nearest,csv};
