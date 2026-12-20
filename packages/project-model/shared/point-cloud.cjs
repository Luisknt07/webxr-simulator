'use strict';

// A scan is a revisioned resource of the level. Only the non-destructive
// edits and camera poses are stored here, never vertices or arbitrary URLs.
const atelier='demo-atelier-3dgs',sample='demo-drone-building',apartment='demo-apartment-kirkland';
const tourMedia=require('./tour-media.cjs');
const examples=require('./tour-samples.cjs');
const samplePath=examples.files[0];
function example(id){
  if(id===atelier)return {path:examples.atelier,name:'Atelier',credit:'Stephane Agullo · sa3d.fr'};
  if(id===sample)return {path:samplePath,surface:examples.building,name:'Edificio',credit:'Vuelo de Matthew Guertin'};
  if(id===apartment)return {path:examples.apartment,surface:examples.interior,name:'Apartamento',credit:'Escaneo de Tosolini Productions'};
}
const {CLOUD_EXTENSIONS:extensions,isPanorama}=require('../../render-three/schema/asset-limits.js');
const supported=path=>typeof path==='string'&&extensions.includes(path.split('.').pop().toLowerCase());
const full=[0,0,0,1,1,1];

function check(ok,message='Revisa los parámetros de la nube de puntos.'){
  if(!ok)throw Error(message);
}
function number(v,min,max){
  check(Number.isFinite(v)&&v>=min&&v<=max);
  return v;
}
function vector(v,n,lo,hi){
  check(Array.isArray(v)&&v.length===n);
  return Array.from(v,x=>number(x,lo,hi));
}
function box(v){
  const a=vector(v,6,0,1);
  check(a.slice(0,3).every((x,i)=>x<a[i+3]),'El recorte debe tener un volumen positivo.');
  return a;
}
function validId(v){
  check(typeof v==='string'&&/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,199}$/.test(v),'Referencia de captura no válida.');
  return v;
}
function indoorSettings(value){
  check(value&&typeof value==='object'&&!Array.isArray(value),'Revisa la planta interior.');
  const {eye=1.60,speed=1.2,floor}=value;
  return {eye:number(eye,1,2),speed:number(speed,.4,2),...(floor===undefined?{}:{floor:number(floor,-1e13,1e13)})};
}
function normalize(input){
  check(input&&typeof input==='object');
  const {asset,show=true,up='z',style='rgb',size=1,detail='auto',clip=full,cuts=[],views=[],
    collisions=true,barriers=[],units=1,immersive=true,shared=true,surface,finish='auto',
    background=asset===sample?'park':'off',panorama,rotation=0,reflection=.8,exposure=0}=input;
  check(typeof show==='boolean'&&['y','z'].includes(up)&&['rgb','height','gray'].includes(style));
  check(['auto','light','high'].includes(detail));
  check(Array.isArray(cuts)&&cuts.length<=8&&Array.isArray(views)&&views.length<=48);
  check(['auto','smooth','points'].includes(finish),'Elige una forma de visualización.');
  check(views.filter(v=>v?.walkStart===true).length<=1,'Elige un solo punto de entrada a pie.');
  check([collisions,immersive,shared].every(v=>typeof v==='boolean'));
  check([.001,.01,.3048,1].includes(units),'Selecciona la unidad de la captura.');
  check(['park','off','panorama'].includes(background),'Elige un entorno disponible.');
  const lighting={background,rotation:number(rotation,-180,180),reflection:number(reflection,0,1),exposure:number(exposure,-2,2)};
  if(background==='panorama')lighting.panorama=validId(panorama);
  check(Array.isArray(barriers)&&barriers.length<=32,'Se admiten hasta 32 barreras.');
  return {asset:validId(asset),show,up,style,finish,...lighting,...(input.indoor===undefined?{}:{indoor:indoorSettings(input.indoor)}),...(surface===undefined?{}:{surface:validId(surface)}),collisions,units,immersive,shared,barriers:barriers.map(box),size:number(size,.35,3),detail,clip:box(clip),cuts:cuts.map(box),
    views:views.map(v=>{
      check(v&&typeof v.name==='string'&&v.name.trim()&&v.name.length<=60,'Pon un nombre corto a cada vista.');
      check(v.walkStart===undefined||typeof v.walkStart==='boolean');
      const pos=vector(v.pos,3,-16,16),target=vector(v.target,3,-16,16);
      check(Math.hypot(...pos.map((x,i)=>x-target[i]))>.00001,'La cámara necesita una dirección.');
      const lens=v.lens===undefined?undefined:vector(v.lens,2,.05,3);
      let photo;
      if(v.photo!==undefined){
        check(lens&&v.photo,'La referencia requiere una cámara calibrada.');
        const right=vector(v.photo.right,3,-1.00001,1.00001),up=vector(v.photo.up,3,-1.00001,1.00001);
        check(Math.abs(Math.hypot(...right)-1)<.001&&Math.abs(Math.hypot(...up)-1)<.001&&
          Math.abs(right.reduce((s,x,k)=>s+x*up[k],0))<.001,'Orientación de foto no válida.');
        check(v.photo.sphere===undefined||typeof v.photo.sphere==='boolean');
        photo={asset:validId(v.photo.asset),right,up,...(v.photo.sphere?{sphere:true}:{})};
        if(v.photo.depth!==undefined){
          const {grid,radius}=v.photo.depth||{};
          // Exactly 64 × 32 radial samples, not an arbitrary data URL.
          check(photo.sphere&&typeof grid==='string'&&grid.length===2732&&/^[a-zA-Z0-9+/]{2731}=$/.test(grid),
            'Mapa de profundidad de la panorámica no válido.');
          photo.depth={grid,radius:number(radius,1e-10,1e6)};
        }
      }
      return {name:v.name.trim(),pos,target,...tourMedia.content(v),...(lens?{lens}:{}),...(photo?{photo}:{}),...(v.walkStart?{walkStart:true}:{}),...(v.stop?{stop:validId(v.stop)}:{})};
    })};
}
function validate(level,files){
  const cloud=level.pointCloud;
  if(!cloud)return;
  check(example(cloud.asset)||supported(files.get(cloud.asset)),'La nube de puntos debe ser un archivo SOG, PLY, LAS, LAZ o COPC del proyecto.');
  if(cloud.background==='panorama')check(isPanorama(files.get(cloud.panorama)),'El entorno requiere una imagen 360° del proyecto.');
  if(cloud.surface)check(/\.glb$/i.test(files.get(cloud.surface)||''),'La superficie requiere un GLB del proyecto.');
  for(const view of cloud.views)tourMedia.validateMedia(view,files);
  for(const view of cloud.views)if(view.photo){
    check(isPanorama(files.get(view.photo.asset)),'Falta la fotografía de «'+view.name+'».');
  }
  for(const view of cloud.views)if(view.stop){
    check(level.tour360?.some(s=>s.id===view.stop),'La vista «'+view.name+'» enlaza a una foto eliminada. Actualiza su vínculo.');
  }
}
function preset(){
  return normalize({asset:sample,views:[
    {name:'Vista aérea',pos:[.78,.455,1.01],target:[0,-.045,0]},
    {name:'Acceso',pos:[.038,.012,.66],target:[0,-.008,.39]},
    {name:'Fachada lateral',pos:[.804,.135,.018],target:[.16,-.014,0]},
    {name:'Cubierta',pos:[.24,.94,-.58],target:[0,0,0]},
    {name:'A pie',pos:[0,-.0225,.49],target:[0,-.026,.37],walkStart:true}
  ]});
}
// The LAZ and GLB use the same local metre frame. Turn survey elevations
// into the normalized Y-up frame without rounding the saved viewpoints.
function apartmentTour(){
  const at=(x,y,h)=>[(x+2.234)/26.682,(h-1.12)/26.682,(-2.3045-y)/26.682];
  const pose=(name,x,y,u,v)=>({name,pos:at(x,y,1.6),target:at(u,v,1.18)});
  return normalize({asset:apartment,indoor:{floor:0},views:[
    {...pose('Comedor',2.38,-1.46,5.95,-.46),walkStart:true},
    pose('Sala',7.15,-1.14,4.05,-1.04),
    pose('Cocina',-.66,-3.45,-2.45,-6.1),
    pose('Estudio',-4.85,-1.23,-6.05,1.64),
    pose('Pasillo',-9.67,-1.18,-5,-1.18),
    pose('Habitación',-10.6,1.45,-13.75,.32)
  ]});
}
// SA3D_R&D_XP47, SOG bounds after changing from camera axes to Y up.
function atelierTour(){
  const at=(x,z,y)=>[(x-7.19803619)/65.77763367,(y-7.00517464)/65.77763367,(z+6.31186056)/65.77763367];
  const pose=(name,x,z,u,v,h=1.22)=>({name,pos:at(x,z,1.605),target:at(u,v,h)});
  return normalize({asset:atelier,up:'y',indoor:{floor:.005,speed:.95},views:[
    {...pose('Comedor',6.17,-5.38,8.29,-2.55),walkStart:true,cards:[
      {kind:'info',title:'Explorar Atelier',body:'Estás en el comedor. Gira hacia el patio para ver cómo entra la luz. Elige una estancia en la parte inferior o abre el plano para caminar hasta ella.'},
      {kind:'audio',title:'Audioguía del comedor',body:'La mesa separa la cocina de la sala. Mira hacia la cristalera para encontrar el patio y sigue el paso libre a la izquierda de las sillas.'}
    ]},
    pose('Salón',6.05,-4.39,8.25,-6.05,1.15),
    pose('Cocina',6.22,-3.2,9.9,-2.4),
    pose('Vestíbulo',8.19,-4.29,13.32,-4.45),
    pose('Barra',10.02,-4.26,10.99,-1.93,1.12),
    pose('Estancia',10.84,-2.29,7.7,-4.55,1.18),
    {...pose('Patio',9.61,-2.79,5.2,-3.7,1.25),ambience:{source:'birds',volume:.17}}
  ]});
}
// Public fly-in. Stay in front of the surveyed facade, even between poses.
function approach(){
  const {views}=preset();
  return [views[0],
    {pos:[.47,.232,.895],target:[.028,-.023,.163]},
    {pos:[.192,.079,.747],target:[0,-.005,.311]},views[1],
    {pos:[-.064,-.012,.596],target:[-.023,-.013,.397]},
    {pos:[-.039,-.022,.528],target:[0,-.022,.4]},views[4]];
}
// Only the virtual camera is synchronized. No source coordinates or XR input data.
function presence(data,host=false){
  const pos=vector(data.pos,3,-16,16),target=vector(data.target,3,-32,32);
  check(Number.isInteger(data.index)&&data.index>=0&&data.index<48);
  check(Math.hypot(...target.map((x,i)=>x-pos[i]))>.000001);
  return {route:'cloud',id:validId(data.id),index:data.index,guide:host&&data.guide===true,pos,target};
}
function group(room,config,userId){
  const peers=[];
  if(!room||!config?.shared)return peers;
  for(const person of room.participants||[]){
    const p=person.pose?.panorama;
    if(person.id===userId||!person.online||p?.route!=='cloud'||p.id!==config.asset||p.index>=Math.max(1,config.views.length))continue;
    try{
      const host=person.id===room.hostId&&room.authorityOnline!==false;
      peers.push({...presence(p,host),user:person.id,name:person.displayName||person.username||'Visitante'});
    }catch{/* A stale client cannot interrupt a live tour. */}
  }
  return peers;
}
function budget(detail,mobile){
  return {light:140000,auto:mobile?280000:800000,high:mobile?520000:1600000}[detail];
}
module.exports={atelier,atelierTour,apartmentTour,apartment,example,indoorSettings,sampleURL:examples.url,approach,isPanorama,park:examples.park,terrain:examples.terrain,sampleSurface:examples.building,presence,group,sample,samplePath,extensions,full,normalize,validate,supported,preset,budget};
