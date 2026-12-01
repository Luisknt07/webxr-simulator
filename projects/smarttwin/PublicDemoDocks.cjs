'use strict';

// Generic rear cargo interiors, not a manufacturer replica. Width/height
// reference: https://www.cargobull.com/en/products/box-body/box-semi-trailer/s-bo-express-smart
// Only 6.2 m of cargo space is modelled; no cab, wheels or exterior yard.
const CARGO=Object.freeze({width:2.48,height:2.9,length:6.2});
const DOCKS=Object.freeze([
 Object.freeze({id:'REC-01',label:'MUELLE 01 · RECEPCIÓN',x:12.4,z:-10,outward:-1,queueZ:-12.65,yaw:0}),
 Object.freeze({id:'DES-01',label:'MUELLE 02 · DESPACHO',x:12.4,z:10,outward:1,queueZ:12.65,yaw:Math.PI})
]);

function buildPublicDemoDocks({THREE,schema,document,roomId,additions,part}){
 const collision=()=>schema.defaultBehavior('collision');
 const finish=(color,metalness=0)=>Object.assign(schema.defaultBehavior('surfaceMaterial'),{preset:'custom',color,roughness:.86,metalness,colorMapMode:'none'});
 const batch=(name,color,boxes,solid=true,metalness=0)=>{
  const positions=[];
  for(const [center,size]of boxes){const g=new THREE.BoxBufferGeometry(...size).toNonIndexed();g.translate(...center);positions.push(...g.attributes.position.array);g.dispose();}
  const object=document.addCAD(roomId,{type:'cad',recipe:{steps:[{id:'s1',op:'primitive.mesh',params:{positions},inputs:[]}],output:'s1'},mesh:{positions},color,smoothingAngle:0});
  document.setTransform(object,{position:[0,0,0]});
  document.setProperty(object,'name',name);document.setBehaviors(object,[Object.assign(collision(),{enabled:solid}),finish(color,metalness)]);additions.push(object);return object;
 };
 const queue=(dock)=>{
  const config=Object.assign(schema.defaultBehavior('palletQueue'),{running:true,withPanel:false,palletCapacity:3,palletBayColumns:1,capacity:3,acceptsPallets:true,palletType:'euro-1200x800',width:1.2,depth:.8,columns:1,rows:1,layers:1,delivery:'manual',autoRelease:false});
  const layout=schema.palletQueues.layout(config),marks=[];
  const strip=.025, halfWidth=.63, halfLength=.43;
  for(const bay of layout.pallets){const [x,y,z]=bay.position;for(const side of [-1,1]){
   marks.push([[x+side*halfWidth,y+.004,z],[strip,.004,2*halfLength+strip]]);
   marks.push([[x,y+.004,z+side*halfLength],[2*halfWidth-strip,.004,strip]]);
  }}
  const object=batch((dock.outward<0?'Recepción · pallets del camión ':'06 · despacho al camión ')+dock.id,'#e2bf3c',marks,false);
  document.setBehaviors(object,[config,Object.assign(collision(),{enabled:false}),finish('#e2bf3c')]);document.setTransform(object,{position:[dock.x,1,dock.queueZ],rotation:[0,dock.yaw,0]});
  return object;
 };
 const docks=[];
 for(const dock of DOCKS){
  const {x,z,outward:s}=dock,w=CARGO.width,h=CARGO.height,start=z+s*.22,end=z+s*(CARGO.length+.22),middle=(start+end)/2;
  const shell=batch(dock.id+' · interior de caja de carga','#d2d8d8',[
   [[x-w/2-.035,h/2,middle],[.07,h,CARGO.length]],[[x+w/2+.035,h/2,middle],[.07,h,CARGO.length]],
   [[x,h+.04,middle],[w+.14,.08,CARGO.length]],[[x,h/2,end+s*.035],[w+.14,h,.07]]
  ]);
  const floor=batch(dock.id+' · piso de la caja de carga','#8f7a59',[[[x,-.07,middle],[w,.14,CARGO.length]]]);
  document.setBehaviors(floor,[collision(),schema.defaultBehavior('teleport'),finish('#8f7a59')]);
  const bridge=batch(dock.id+' · placa niveladora enrasada','#9ca9af',[[[x,-.046,z-s*.10],[2.38,.10,.90]]],true,.65);
  const sealZ=z-s*.18, sealBase=.015, sealTop=3.34, jambHeight=sealTop-sealBase;
  const seals=batch(dock.id+' · abrigo y topes de muelle','#27343a',[
   [[x-1.68,sealBase+jambHeight/2,sealZ],[.20,jambHeight,.20]],[[x+1.68,sealBase+jambHeight/2,sealZ],[.20,jambHeight,.20]],
   [[x,3.45,sealZ],[3.56,.22,.20]],
   [[x-1.40,.35,z-s*.12],[.16,.70,.22]],[[x+1.40,.35,z-s*.12],[.16,.70,.22]]
  ]);
  // Mount the raised panel inside the hall, leaving a service gap to the
  // finished lintel. Its own local origin also survives CAD serialization.
  const panelThickness=.065, panelZ=z-s*.13, panelFace=panelZ-s*panelThickness/2;
  const raisedDoor=batch(dock.id+' · puerta seccional elevada','#607c8b',[[[0,0,0],[3.15,.66,panelThickness]]]);
  document.setTransform(raisedDoor,{position:[x,3.92,panelZ]});
  const rails=[];for(const side of [-1,1])for(const y of [.36,.92,1.55])rails.push([[x+side*(w/2-.012),y,middle],[.018,.045,CARGO.length-.10]]);
  const jointStart=z+s*.37, jointEnd=end-s*.01;
  for(let i=1;i<8;i++)rails.push([[x-w/2+i*w/8,.00075,(jointStart+jointEnd)/2],[.006,.0015,Math.abs(jointEnd-jointStart)]]);
  for(const y of [3.68,3.88,4.08])rails.push([[x,y,panelFace-s*.004],[3.12,.018,.014]]);
  batch(dock.id+' · guías y perfiles interiores','#89979c',rails,false,.55);
  batch(dock.id+' · protecciones amarillas','#e2bf3c',[[[x-1.83,.55,z-s*.38],[.14,1.1,.14]],[[x+1.83,.55,z-s*.38],[.14,1.1,.14]]]);
  const lamp=batch(dock.id+' · iluminación interior','#e2ebdf',[[[x,2.875,middle],[.11,.015,CARGO.length-.5]]],false);
  document.setBehaviors(lamp,[Object.assign(collision(),{enabled:false}),Object.assign(finish('#e2ebdf'),{emissiveMode:'custom',emissive:'#dfe8dd',emissiveIntensity:.35})]);
  docks.push({...dock,shell,floor,bridge,seals,raisedDoor,queue:queue(dock),bounds:{min:[x-w/2,0,Math.min(start,end)],max:[x+w/2,h,Math.max(start,end)]}});
 }
 // Personnel traffic has a separate exit, outside both truck approaches.
 const doors=[];
 for(const z of [-10,10]){
  const holes=[{x:12.4,width:3.2,height:3.35}];if(z>0)holes.unshift({x:-6.8,width:1.3,height:2.65});let left=-8.92;
  for(const hole of holes){const edge=hole.x-hole.width/2;if(edge>left)part('CEDI · pared de muelles','#777e80',[(left+edge)/2,2.8,z],[edge-left,5.6,.16],[collision(),finish('#777e80')]);
   part('CEDI · dintel de acceso','#777e80',[hole.x,(5.6+hole.height)/2,z],[hole.width,5.6-hole.height,.16],[collision(),finish('#777e80')]);left=hole.x+hole.width/2;
  }
  if(left<14.92)part('CEDI · pared de muelles','#777e80',[(left+14.92)/2,2.8,z],[14.92-left,5.6,.16],[collision(),finish('#777e80')]);
 }
 for(const dx of [-.625,.625])part('Salida peatonal · marco','#25846c',[-6.8+dx,1.325,10],[.045,2.65,.20],[collision(),finish('#25846c')]);
 doors.push(part('Salida peatonal de emergencia','#2c847b',[-6.8,1.3,10],[1.15,2.6,.065],[collision(),finish('#2c847b'),Object.assign(schema.defaultBehavior('hingeDoor'),{label:'SALIDA PEATONAL',openAngle:-95,duration:.7,distance:3})]));
 return{docks,doors,batch,CARGO};
}
module.exports={CARGO,DOCKS,buildPublicDemoDocks};
