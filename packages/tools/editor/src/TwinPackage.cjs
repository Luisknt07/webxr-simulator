'use strict';
const cloud=require('../../../project-model/shared/point-cloud.cjs');
const tours=require('../../../project-model/shared/panorama-tour.cjs');
const samples=require('../../../project-model/shared/tour-samples.cjs');
const {MAX_ASSET_BYTES}=require('../../../render-three/schema/asset-limits.js');
const signature='STWIN01\n';
const maxHeader=4*1024*1024,maxFiles=256,maxBytes=1536*1024*1024;

function check(ok){
  if(!ok)throw Error('Paquete de gemelo no válido o incompleto. Vuelve a exportarlo desde Studio.');
}
function limits(files,total){
  if(files>maxFiles||total>maxBytes)throw Error('El paquete admite 256 archivos y 1,5 GiB en total.');
}
function scene(data){
  const pointCloud=cloud.normalize(data.pointCloud);
  const tour360=data.tour360?tours.normalize(data.tour360):undefined;
  return {pointCloud,...(tour360?{tour360}:{})};
}
function validate(data,files){
  cloud.validate(data,files);
  tours.validateFiles(data.tour360,files);
}
// Only known resource slots can request a file. Never copy unrelated resources,
// project credentials, server URLs, or strings embedded in labels and scripts.
function references({pointCloud:scan,tour360},visit){
  function ref(row,key,builtIn=false){
    if(row?.[key]&&!builtIn)row[key]=visit(row[key]);
  }
  ref(scan,'asset',!!cloud.example(scan.asset));
  ref(scan,'surface');ref(scan,'panorama');
  for(const stop of [...scan.views,...(tour360||[])]){
    if(stop.asset)ref(stop,'asset');
    ref(stop.photo,'asset',samples.media.has(stop.photo?.asset));
    ref(stop.ambience,'asset');
    for(const card of stop.cards||stop.points||[])for(const key of ['image','video','audio'])
      ref(card,key,!!stop.cards&&samples.media.has(card[key]));
  }
}
function required(data){
  const ids=new Set();
  references(data,id=>{ids.add(id);return id;});
  return ids;
}
function filename(value){
  check(typeof value==='string'&&value.length>0&&value.length<=255&&!/[\\/\x00-\x1f:]/.test(value));
  return value;
}
function mime(name){
  const ext=name.split('.').pop().toLowerCase();
  return ({jpg:'image/jpeg',jpeg:'image/jpeg',png:'image/png',webp:'image/webp',mp4:'video/mp4',webm:'video/webm',
    wav:'audio/wav',mp3:'audio/mpeg',ogg:'audio/ogg',m4a:'audio/mp4',aac:'audio/aac',flac:'audio/flac',glb:'model/gltf-binary'})[ext]||'application/octet-stream';
}
// A short versioned JSON directory followed by Blob parts. No base64 in the
// document, no unbounded decompression and no copy of the whole file in JS.
async function pack(pointCloud,panoramas,library,progress=()=>{}){
  const data=scene({pointCloud,tour360:pointCloud.views.some(v=>v.stop)?panoramas:undefined});
  const ids=required(data);
  const names=new Map(library.imports.map(e=>[e.id,e.path]));
  validate(data,names);
  const entries=[],parts=[];
  let total=0;
  limits(ids.size,0);
  for(const id of ids){
    const item=library.imports.find(e=>e.id===id);
    check(item);
    const name=filename(item.path.split('/').pop());
    progress(entries.length+1,ids.size,name);
    const response=await fetch(library.getURL(item),{credentials:'same-origin'});
    if(!response.ok)throw Error('No se pudo leer '+name);
    const blob=await response.blob();
    check(blob.size&&blob.size<=MAX_ASSET_BYTES);
    total+=blob.size;limits(ids.size,total);
    entries.push({id,name,size:blob.size});parts.push(blob);
  }
  const header=new TextEncoder().encode(JSON.stringify({data,entries}));
  check(header.length<=maxHeader);
  const size=new DataView(new ArrayBuffer(4));
  size.setUint32(0,header.length,true);
  return new File([signature,size.buffer,header,...parts],'gemelo.stwin',{type:'application/octet-stream'});
}
async function open(file){
  check(file?.size>=12&&await file.slice(0,8).text()===signature);
  const length=new DataView(await file.slice(8,12).arrayBuffer()).getUint32(0,true);
  let offset=12+length;
  check(length<=maxHeader&&offset<=file.size);
  let directory;
  try{directory=JSON.parse(await file.slice(12,offset).text());}catch(_){check(false);}
  check(directory?.data&&Array.isArray(directory.entries));
  const {entries}=directory,data=scene(directory.data);
  limits(entries.length,file.size-offset);
  const ids=required(data),names=new Map(),files=[];
  check(entries.length===ids.size);
  for(const item of entries){
    check(item&&ids.delete(item.id)&&Number.isSafeInteger(item.size)&&item.size>0&&item.size<=MAX_ASSET_BYTES);
    const name=filename(item.name),end=offset+item.size;
    check(end<=file.size);
    files.push(new File([file.slice(offset,end)],name,{type:mime(name)}));
    names.set(item.id,name);offset=end;
  }
  check(!ids.size&&offset===file.size);
  validate(data,names);
  return {files,linked:!!data.tour360,restore(records){
    check(records.length===files.length);
    const map=new Map(entries.map((e,i)=>[e.id,records[i].id]));
    const copy=scene(data);
    references(copy,id=>map.get(id));
    validate(copy,new Map(records.map(r=>[r.id,r.path])));
    return copy;
  }};
}
// Cube exports face the horizontal component of their camera. Convert the
// neighbouring world positions into azimuths in that image, including the seam.
function lightTour(scan,ids,builtIns=new Map()){
  check(ids.length===scan.views.length&&ids.length);
  const rows=scan.views.map(({name,target,pos,ambience,cards=[]},i)=>{
    const dx=target[0]-pos[0],dz=target[2]-pos[2];
    const tilt=Math.atan2(target[1]-pos[1],Math.hypot(dx,dz))*180/Math.PI;
    const points=[];
    for(const j of [i+1,i-1]){
      const next=scan.views[j];if(!next)continue;
      const x=next.pos[0]-pos[0],z=next.pos[2]-pos[2],y=next.pos[1]-pos[1];
      const distance=Math.hypot(x,z);
      let yaw=distance>.000001?tours.offset(Math.atan2(x,-z)*180/Math.PI-cloud.heading(scan.views[i])):j>i?15:-15;
      const pitch=Math.min(60,Math.max(-65,Math.atan2(y,distance)*180/Math.PI-10));
      if(points.length&&Math.abs(tours.offset(points[0].yaw-yaw))<12&&Math.abs(points[0].pitch-pitch)<12)
        yaw=tours.offset(yaw-17);
      points.push({kind:'link',title:next.name,to:'twin-'+(j+1),yaw,pitch});
    }
    let k=0;
    for(const card of cards){
      if(card.panorama)continue;
      const point={...card,yaw:tours.offset((k%6)*32-40),pitch:20+24*Math.floor(k/6)};
      if(card.pin){
        const [x,y,z]=card.pin.map((v,n)=>v-pos[n]);
        point.yaw=tours.offset(Math.atan2(x,-z)*180/Math.PI-cloud.heading(scan.views[i]));
        point.pitch=Math.min(85,Math.max(-85,Math.atan2(y,Math.hypot(x,z))*180/Math.PI));
        delete point.pin;
      }
      for(const key of ['image','video','audio'])if(builtIns.has(point[key]))point[key]=builtIns.get(point[key]);
      points.push(point);k++;
    }
    return {asset:ids[i],id:'twin-'+(i+1),title:name,points,heading:0,tilt:Math.min(80,Math.max(-80,tilt)),ambience};
  });
  return tours.normalize(rows);
}
async function installRoute(editor,scan,images,assertCurrent,signal){
  const files=images.slice(),extras=new Map();
  for(const view of scan.views)for(const card of view.cards||[]){
    if(card.panorama)continue;
    for(const key of ['image','video','audio']){
      const id=card[key],demo=samples.media.get(id);
      if(!demo||extras.has(id))continue;
      assertCurrent();
      const response=await fetch(demo.path,{signal});
      if(!response.ok)throw Error('Falta el recurso '+demo.name);
      extras.set(id,files.length);
      files.push(new File([await response.blob()],demo.name,{type:mime(demo.name)}));
    }
  }
  limits(files.length,files.reduce((sum,f)=>sum+f.size,0));
  assertCurrent();
  if(signal.aborted)throw Error('Creación cancelada.');
  const records=await editor.importFiles(files);
  assertCurrent();
  const ids=records.slice(0,images.length).map(item=>item.id);
  for(const [key,i] of extras)extras.set(key,records[i].id);
  const rows=lightTour(scan,ids,extras);
  tours.validateFiles(rows,new Map(editor.library.imports.map(e=>[e.id,e.path])));
  return rows;
}

module.exports={open,pack,lightTour,installRoute};
