'use strict';

// A scan is a revisioned resource of the level. Only the non-destructive
// edits and camera poses are stored here, never vertices or arbitrary URLs.
const survey=require('./capture-survey.cjs');
const tourMedia=require('./tour-media.cjs');
const examples=require('./tour-samples.cjs');
const [{id:sample,path:samplePath},{id:apartment},{id:atelier}]=examples.tours;
function example(id){return examples.tours.find(tour=>tour.id===id);}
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
// All corrections are relative to the source colours. No transcode on save.
function grade(input={}){
  check(input&&typeof input==='object'&&!Array.isArray(input),'Revisa la corrección de color.');
  const {shadows=0,highlights=0,contrast=0,saturation=0,warmth=0,near=0}=input;
  return {shadows:number(shadows,-1,1),highlights:number(highlights,-1,1),
    contrast:number(contrast,-1,1),saturation:number(saturation,-1,1),
    warmth:number(warmth,-1,1),near:number(near,0,2)};
}
// Panorama pose in the level frame, independent from the scan's Y/Z convention.
function anchor(asset,angles){
  const [a,b,c]=vector(angles,3,-180,180);
  check(Math.abs(b)<=90&&Math.abs(c)<=90,'Revisa la orientación de la panorámica.');
  const rad=Math.PI/180,h=a*rad,t=b*rad,r=c*rad;
  const x=[Math.cos(h),0,Math.sin(h)],y=[-Math.sin(h)*Math.sin(t),Math.cos(t),Math.cos(h)*Math.sin(t)];
  return {asset:validId(asset),sphere:true,angles:[a,b,c],
    right:x.map((n,i)=>n*Math.cos(r)+y[i]*Math.sin(r)),
    up:y.map((n,i)=>n*Math.cos(r)-x[i]*Math.sin(r))};
}
// Animation keys share the normalized Y-up space of the saved cameras.
// All measurements and travel speeds are converted to metres at playback.
const actors={drone:'Dron de inspección',robot:'Robot de limpieza',butterflies:'Mariposas'};
function simulation(value){
  check(value&&typeof value==='object'&&!Array.isArray(value)&&typeof value.actor==='string'&&
    Object.hasOwn(actors,value.actor),'Elige una simulación de la lista.');
  const {actor,path=[],rate=1,play=true}=value;
  check(typeof play==='boolean'&&Array.isArray(path)&&(!path.length||path.length>=2&&path.length<=16),
    'La ruta necesita entre 2 y 16 posiciones.');
  const points=Array.from(path,p=>vector(p,3,-16,16));
  points.forEach((p,i)=>{
    const q=points[(i+1)%points.length];
    check(Math.hypot(p[0]-q[0],p[2]-q[2],actor==='robot'?0:p[1]-q[1])>1e-6,'Separa las posiciones consecutivas de la simulación.');
  });
  return {actor,path:points,rate:number(rate,.25,2),play};
}
function reviewGeometry(data){
  const {survey:receipt,asset,up='z',surface,clip=full,cuts=[]}=data;
  if(!receipt?.geometry||receipt.changed)return;
  if(receipt.asset!==asset||surface||up!=='y'||cuts.length||!Array.isArray(clip)||
     clip.length!==6||clip.some((v,i)=>v!==full[i])){
    receipt.changed=true;
    receipt.result='changed';
  }
}

// Oriented selection in the same centered, uniform coordinates as camera stops.
// A proposal selects original samples. It never certifies a dimension.
function volume(input){
  check(input&&typeof input==='object','Revisa la selección de la captura.');
  const {label,kind,center,size,yaw,support,views,locked=false,visible=true}=input;
  check(typeof label==='string'&&label.trim()&&label.length<=60&&!/[<>\u0000-\u001f]/.test(label));
  check(['plane','object'].includes(kind)&&typeof locked==='boolean'&&typeof visible==='boolean');
  check(Number.isSafeInteger(support)&&support>=6&&support<=1e8&&Number.isInteger(views)&&views>=2&&views<=24);
  const item={label:label.trim(),kind,center:vector(center,3,-2,2),size:vector(size,3,1e-7,4),
    yaw:number(yaw,-360,360),support,views,locked,visible};
  if(input.mask!==undefined){
    const m=input.mask;
    check(m&&kind==='object'&&Number.isInteger(m.views)&&m.views>=2&&m.views<=views&&
      typeof m.bits==='string'&&m.bits.length===2304&&/^[a-zA-Z0-9+/]+$/.test(m.bits)&&
      (m.enabled===undefined||typeof m.enabled==='boolean'),'Silueta de objeto no válida.');
    // Anchor the visual hull in the original frame, even after resizing the selection.
    item.mask={bits:m.bits,views:m.views,enabled:m.enabled!==false,center:vector(m.center,3,-2,2),
      size:vector(m.size,3,1e-7,4),yaw:number(m.yaw,-360,360)};
  }
  if(input.mesh!==undefined)item.mesh=meshOptions(input.mesh);
  return item;
}
function meshOptions(m){
  check(m&&['fine','normal'].includes(m.detail)&&[0,1,3].includes(m.smooth)&&
    typeof m.cleanup==='boolean'&&Array.isArray(m.erase)&&m.erase.length<=64,'Revisa los ajustes de la malla.');
  // The brush stays in scan coordinates when the user refits the volume.
  const erase=Array.from(m.erase,v=>{
    const stroke=vector(v,4,-2,2);
    check(stroke[3]>0&&stroke[3]<=1,'Radio de borrado no válido.');
    return stroke;
  });
  check(m.photos===undefined||typeof m.photos==='boolean');
  check(m.neural===undefined||typeof m.neural==='boolean');
  return {detail:m.detail,smooth:m.smooth,cleanup:m.cleanup,erase,...(m.photos===false?{photos:false}:{}),...(m.neural?{neural:true}:{})};
}
const maskSide=24;
function maskCells({bits}){
  const bytes=atob(bits),out=new Uint8Array(maskSide**3);
  for(let i=0;i<out.length;i++)out[i]=bytes.charCodeAt(i>>3)&(1<<(i&7))?255:0;
  return out;
}
function volumeFilter({center:[cx,cy,cz],size:[w,h,d],yaw,mask}){
  const c=Math.cos(yaw*Math.PI/180),s=Math.sin(yaw*Math.PI/180);
  const inside=(x,y,z)=>Math.abs(y-cy)<=h/2&&Math.abs(c*(x-cx)-s*(z-cz))<=w/2&&Math.abs(s*(x-cx)+c*(z-cz))<=d/2;
  if(!mask?.enabled)return inside;
  const cells=maskCells(mask),cos=Math.cos(mask.yaw*Math.PI/180),sin=Math.sin(mask.yaw*Math.PI/180);
  const [a,b,f]=mask.center,[sx,sy,sz]=mask.size;
  const cell=u=>Math.min(maskSide-1,Math.floor((u+.5)*maskSide));
  return (x,y,z)=>{
    if(!inside(x,y,z))return false;
    const i=(cos*(x-a)-sin*(z-f))/sx,j=(y-b)/sy,k=(sin*(x-a)+cos*(z-f))/sz;
    if(Math.max(Math.abs(i),Math.abs(j),Math.abs(k))>.5)return false;
    return cells[cell(i)+maskSide*(cell(j)+maskSide*cell(k))]!==0;
  };
}

function normalize(input){
  check(input&&typeof input==='object');
  const {asset,show=true,up='z',style='rgb',size=1,detail='auto',clip=full,cuts=[],views=[],
    collisions=true,barriers=[],units=1,immersive=true,shared=true,surface,finish='auto',
    background=asset===sample?'park':'off',panorama,rotation=0,reflection=.8,exposure=0}=input;
  check(input.enhance===undefined||typeof input.enhance==='boolean');
  check(typeof show==='boolean'&&['y','z'].includes(up)&&['rgb','height','gray'].includes(style));
  check(['auto','light','high'].includes(detail));
  check(Array.isArray(cuts)&&cuts.length<=8&&Array.isArray(views)&&views.length<=48);
  check(['auto','smooth','points'].includes(finish),'Elige una forma de visualización.');
  check(views.filter(v=>v?.walkStart===true).length<=1,'Elige un solo punto de entrada a pie.');
  check([collisions,immersive,shared].every(v=>typeof v==='boolean'));
  const volumes=input.volumes===undefined?[]:input.volumes;
  check(Array.isArray(volumes)&&volumes.length<=32,'Se admiten hasta 32 selecciones 3D.');
  const receipt=input.survey===undefined?undefined:survey.receipt(input.survey);
  // The measured resource is the original uncut, Y-up reconstruction.
  // Hiding an area changes the evidence, unlike changing lighting or adding a label.
  reviewGeometry({survey:receipt,asset,up,surface,clip,cuts});
  if(receipt?.result==='passed'||receipt?.changed&&units===receipt.scale){
    check(units===receipt.scale,'La escala de la captura no coincide con su control dimensional.');
  }else check([.001,.01,.3048,1].includes(units),'Selecciona la unidad de la captura.');
  check(['park','off','panorama'].includes(background),'Elige un entorno disponible.');
  let pathSamples=0;
  const lighting={background,rotation:number(rotation,-180,180),reflection:number(reflection,0,1),exposure:number(exposure,-2,2)};
  if(background==='panorama')lighting.panorama=validId(panorama);
  check(Array.isArray(barriers)&&barriers.length<=32,'Se admiten hasta 32 barreras.');
  return {asset:validId(asset),show,up,style,finish,...lighting,...(receipt?{survey:receipt}:{}),
    ...(input.roomMesh===undefined?{}:{roomMesh:meshOptions(input.roomMesh)}),
    ...(volumes.length?{volumes:volumes.map(volume)}:{}),
    ...(input.simulation===undefined?{}:{simulation:simulation(input.simulation)}),
    ...(input.enhance===false?{enhance:false}:{}),...(input.grade===undefined?{}:{grade:grade(input.grade)}),...(input.indoor===undefined?{}:{indoor:indoorSettings(input.indoor)}),...(surface===undefined?{}:{surface:validId(surface)}),collisions,units,immersive,shared,barriers:barriers.map(box),size:number(size,.35,3),detail,clip:box(clip),cuts:cuts.map(box),
    views:views.map(v=>{
      check(v&&typeof v.name==='string'&&v.name.trim()&&v.name.length<=60,'Pon un nombre corto a cada vista.');
      check(v.walkStart===undefined||typeof v.walkStart==='boolean');
      const pos=vector(v.pos,3,-16,16),target=vector(v.target,3,-16,16);
      check(Math.hypot(...pos.map((x,i)=>x-target[i]))>.00001,'La cámara necesita una dirección.');
      const lens=v.lens===undefined?undefined:vector(v.lens,2,.05,3);
      let cameraPath;
      if(v.cameraPath!==undefined){
        const rows=v.cameraPath;
        check(Array.isArray(rows)&&rows.length>=3&&(pathSamples+=rows.length)<=768,'Trayectoria de cámara demasiado larga o incompleta.');
        cameraPath=Array.from(rows,row=>{
          const p=vector(row,6,-16,16);
          check(Math.abs(Math.hypot(...p.slice(3))-1)<.001,'Dirección de trayectoria inválida.');
          return p;
        });
      }
      let photo;
      if(v.photo?.angles!==undefined){
        check(v.photo.sphere===true&&!v.photo.depth&&!lens,'La panorámica manual necesita una vista sin calibración previa.');
        photo=anchor(v.photo.asset,v.photo.angles);
      }else if(v.photo!==undefined){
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
      return {name:v.name.trim(),pos,target,...tourMedia.content(v),...(cameraPath?{cameraPath}:{}),...(lens?{lens}:{}),...(photo?{photo}:{}),...(v.walkStart?{walkStart:true}:{}),...(v.stop?{stop:validId(v.stop)}:{})};
    })};
}
function validate(level,files){
  const cloud=level.pointCloud;
  if(!cloud)return;
  check(example(cloud.asset)||supported(files.get(cloud.asset)),'La nube de puntos debe ser un archivo SOG, PLY, LAS, LAZ o COPC del proyecto.');
  if(cloud.background==='panorama')check(isPanorama(files.get(cloud.panorama)),'El entorno requiere una imagen 360° del proyecto.');
  if(cloud.surface)check(/\.glb$/i.test(files.get(cloud.surface)||''),'La superficie requiere un GLB del proyecto.');
  for(const view of cloud.views)tourMedia.validateMedia(view,files,examples.media);
  for(const view of cloud.views)if(view.photo){
    check((view.photo.angles&&examples.tours.some(t=>t.sphere===view.photo.asset))||isPanorama(files.get(view.photo.asset)),'Falta la fotografía de «'+view.name+'».');
  }
  for(const view of cloud.views)if(view.stop){
    check(level.tour360?.some(s=>s.id===view.stop),'La vista «'+view.name+'» enlaza a una foto eliminada. Actualiza su vínculo.');
  }
}
// The demonstration panoramas were rendered looking down the horizontal
// component of their own camera. Bind each only to its actual viewpoint.
function describe(id,views){
  const rows=examples.describe(id,views);
  const t=example(id),v=rows.find(row=>row.name===t.panorama);
  if(v)v.photo=anchor(t.sphere,[heading(v),0,0]);
  return rows;
}
function heading({pos,target}){
  return Math.atan2(target[0]-pos[0],pos[2]-target[2])*180/Math.PI;
}
function preset(){
  return normalize({asset:sample,simulation:{actor:'drone',path:[
    [.69,.413,.893],[.599,.386,.86],[.397,.284,.698],[.263,.18,.381],
    [.333,.184,.09],[.512,.277,.292],[.663,.352,.62],[.741,.415,.835]
  ]},views:describe(sample,[
    {name:'Vista aérea',pos:[.78,.455,1.01],target:[0,-.045,0]},
    {name:'Acceso',pos:[.038,.012,.66],target:[0,-.008,.39]},
    {name:'Fachada lateral',pos:[.804,.135,.018],target:[.16,-.014,0]},
    {name:'Cubierta',pos:[.24,.94,-.58],target:[0,0,0]},
    {name:'A pie',pos:[0,-.0225,.49],target:[0,-.026,.37],walkStart:true}
  ])});
}
// The LAZ and GLB use the same local metre frame. Turn survey elevations
// into the normalized Y-up frame without rounding the saved viewpoints.
function apartmentTour(){
  const at=(x,y,h)=>[(x+2.234)/26.682,(h-1.12)/26.682,(-2.3045-y)/26.682];
  const pose=(name,x,y,u,v)=>({name,pos:at(x,y,1.6),target:at(u,v,1.18)});
  const floor=(side,distance)=>at(2.38+.962936*distance+.26973*side,-1.46+.26973*distance-.962936*side,0);
  return normalize({asset:apartment,indoor:{floor:0},simulation:{actor:'robot',path:[
    floor(.53,3.46),floor(-.29,3.99),floor(.25,4.42),floor(1.2,4.71),floor(1.35,3.78)
  ]},views:describe(apartment,[
    {...pose('Comedor',2.38,-1.46,5.95,-.46),walkStart:true},
    pose('Sala',7.15,-1.14,4.05,-1.04),
    pose('Cocina',-.66,-3.45,-2.45,-6.1),
    pose('Estudio',-4.85,-1.23,-6.05,1.64),
    pose('Pasillo',-9.67,-1.18,-5,-1.18),
    pose('Habitación',-10.6,1.45,-13.75,.32)
  ])});
}
// SA3D_R&D_XP47, SOG bounds after changing from camera axes to Y up.
function atelierTour(){
  const at=(x,z,y)=>[(x-7.19803619)/65.77763367,(y-7.00517464)/65.77763367,(z+6.31186056)/65.77763367];
  const pose=(name,x,z,u,v,h=1.22)=>({name,pos:at(x,z,1.605),target:at(u,v,h)});
  return normalize({asset:atelier,up:'y',indoor:{floor:.005,speed:.95},simulation:{actor:'butterflies',path:[
    at(6.92,-4.23,1.48),at(6.75,-3.95,1.32),at(6.62,-3.61,1.60),at(7.1,-3.45,1.71),
    at(7.52,-3.54,1.34),at(7.69,-3.16,1.18),at(7.32,-3.89,1.42),at(7.24,-4.43,1.60)
  ]},views:describe(atelier,[
    {...pose('Comedor',6.17,-5.38,8.29,-2.55),walkStart:true},
    pose('Salón',6.05,-4.39,8.25,-6.05,1.15),
    pose('Cocina',6.22,-3.2,9.9,-2.4),
    pose('Vestíbulo',8.19,-4.29,13.32,-4.45),
    pose('Barra',10.02,-4.26,10.99,-1.93,1.12),
    pose('Estancia',10.84,-2.29,7.7,-4.55,1.18),
    pose('Patio',9.61,-2.79,5.2,-3.7,1.25)
  ])});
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
// Only identifiers in the published stop and a normalized simulation clock
// cross the room boundary. Never relay URLs, audio controls or tracked poses.
function presence(data,host=false){
  const pos=vector(data.pos,3,-16,16),target=vector(data.target,3,-32,32);
  check(Number.isInteger(data.index)&&data.index>=0&&data.index<48);
  check(Math.hypot(...target.map((x,i)=>x-pos[i]))>.000001);
  const result={route:'cloud',id:validId(data.id),index:data.index,guide:host&&data.guide===true,pos,target};
  if(result.guide&&data.clock!==undefined){
    const c=data.clock;
    check(c&&typeof c.playing==='boolean'&&typeof c.actor==='string'&&Object.hasOwn(actors,c.actor));
    result.clock={actor:c.actor,phase:number(c.phase,0,1),rate:number(c.rate,.25,2),playing:c.playing};
  }
  if(result.guide&&data.card!==undefined){
    check(Number.isInteger(data.card)&&data.card>=0&&data.card<12);
    result.card=data.card;
  }
  return result;
}
const guideTimeout=5000;
function group(room,config,userId){
  const peers=[];
  if(!room||!config?.shared)return peers;
  for(const person of room.participants||[]){
    const p=person.pose?.panorama;
    if(person.id===userId||!person.online||p?.route!=='cloud'||p.id!==config.asset||p.index>=Math.max(1,config.views.length))continue;
    try{
      const host=person.id===room.hostId&&room.authorityOnline!==false;
      // Both timestamps come from the same server. Half the poll RTT is
      // only an estimate of the remaining delay, never a client wall clock.
      const ageMs=Number.isFinite(room.serverTime)&&Number.isFinite(person.pose.guideAt)?
        Math.max(0,room.serverTime-person.pose.guideAt)+(room.pollMs||0)/2:0;
      const peer=presence(p,host&&ageMs<guideTimeout);
      if(peer.guide){
        peer.ageMs=ageMs;
        if(!config.views[p.index]?.cards?.[peer.card])delete peer.card;
        if(peer.clock?.actor!==config.simulation?.actor)delete peer.clock;
      }
      peers.push({...peer,user:person.id,name:person.displayName||person.username||'Visitante'});
    }catch{/* A stale client cannot interrupt a live tour. */}
  }
  return peers;
}
// Correct small clock differences across the wrap by the shortest path.
// A late join, a pause or a seek takes the exact published phase.
function guideTime(clock,duration,ageMs,rate,previous){
  const at=(clock.phase*duration+(clock.playing?ageMs*rate/1000:0))%duration;
  if(!clock.playing||!Number.isFinite(previous))return at;
  const drift=(at-previous+1.5*duration)%duration-.5*duration;
  return Math.abs(drift)>.25?at:(previous+.45*drift+duration)%duration;
}
function budget(detail,mobile){
  return {light:140000,auto:mobile?280000:800000,high:mobile?520000:1600000}[detail];
}
module.exports={meshOptions,maskSide,maskCells,volume,volumeFilter,reviewGeometry,surveyStates:survey.states,actors,simulation,atelier,atelierTour,apartmentTour,apartment,example,indoorSettings,sampleURL:examples.url,approach,isPanorama,park:examples.park,terrain:examples.terrain,sampleSurface:examples.building,presence,group,guideTime,guideTimeout,sample,samplePath,extensions,full,grade,heading,anchor,normalize,validate,supported,preset,budget};
