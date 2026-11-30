import * as THREE from 'three';

const material=(color,roughness=.62,extra={})=>new THREE.MeshStandardMaterial({color:new THREE.Color(color).convertSRGBToLinear(),roughness,...extra});
const vector=(x,y,z)=>new THREE.Vector3(x,y,z);
const clamp=THREE.Math.clamp;

function surface(rows,columns,sample,closed=false,pole=null){
 const positions=[],indices=[];
 for(let row=0;row<rows;row++)for(let column=0;column<columns;column++)positions.push(...sample(row,column).toArray());
 for(let row=0;row<rows-1;row++)for(let column=0;column<columns-(closed?0:1);column++){
  const a=row*columns+column,b=row*columns+(column+1)%columns;
  indices.push(a,a+columns,b,b,a+columns,b+columns);
 }
 if(pole){
  const first=(rows-1)*columns;
  positions.push(...pole.toArray());
  for(let i=0;i<columns;i++)indices.push(first+i,rows*columns,first+(i+1)%columns);
 }
 const result=new THREE.BufferGeometry();
 result.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));result.setIndex(indices);result.computeVertexNormals();
 return result;
}

function mesh(root,name,geometry,surfaceMaterial){
 const object=new THREE.Mesh(geometry,surfaceMaterial);object.name=name;object.raycast=()=>{};root.add(object);return object;
}

function tube(root,name,points,radius,surfaceMaterial){
 const path=new THREE.CatmullRomCurve3(points);
 return mesh(root,name,new THREE.TubeBufferGeometry(path,Math.max(5,points.length*2),radius,5,false),surfaceMaterial);
}

export function measureHead(surfaces){
 const scalp=new THREE.Box3(),face=new THREE.Box3(),center=new THREE.Vector3();
 let count=0;
 for(const geometry of surfaces){
  const p=geometry.attributes.position;
  for(let i=0;i<p.count;i++){
   center.fromBufferAttribute(p,i);
   if(center.y>=.039&&center.y<=.092){scalp.expandByPoint(center);count++;}
   if(center.z<.053&&center.y<.027&&center.y>-.131)face.expandByPoint(center);
  }
 }
 if(!count){scalp.min.set(-.074,.039,-.037);scalp.max.set(.074,.09,.143);}
 if(face.isEmpty()){face.min.set(-.068,-.127,-.05);face.max.set(.068,.026,.052);}
 const front=scalp.min.z-.009,back=scalp.max.z+.012;
 return {top:.039,rx:Math.max(.078,Math.abs(scalp.min.x),Math.abs(scalp.max.x))+.009,rz:Math.max(.079,(back-front)/2),
  z:(front+back)/2,chin:clamp(face.min.y,-.14,-.094),cheek:clamp(Math.max(-face.min.x,face.max.x),.059,.090),surfaces};
}

export function crownProfile(fit,cap){
 return {base:fit.top,rx:fit.rx*(cap?.99:1.06),rz:fit.rz*(cap?.99:1.045),z:fit.z,height:cap?.092:.106,power:cap?2.35:2.18};
}

// Keep the hair below the crown. The smooth falloff preserves strands below
// the brow line and the same envelope is used to generate the shell itself.
export function fitHair(point,crown){
 if(point.y<crown.base-.006)return;
 const strength=clamp((point.y-crown.base+.006)/.021,0,1);
 const y=Math.min(point.y,crown.base+crown.height*.82);
 const level=clamp((y-crown.base)/crown.height,0,1);
 const allowance=.92*Math.sqrt(1-Math.pow(level,crown.power));
 const depth=point.z-crown.z;
 const size=Math.hypot(point.x/crown.rx,depth/crown.rz);
 const compression=size>allowance?allowance/size:1;
 point.x*=1+(compression-1)*strength;point.z=crown.z+depth*(1+(compression-1)*strength);point.y=y;
}

function helmet(root,fit,style){
 const cap=style==='cap',profile=crownProfile(fit,cap);
 const {base,height,rx,rz,z,power}=profile;
 const colors={helmet:'#dfa825','helmet-white':'#d4d9dc','helmet-blue':'#326495',cap:'#243749'};
 const shell=material(colors[style],cap?.87:.49),liner=material('#344047',.84);
 const levels=[0,.14,.31,.49,.67,.81,.91,.97,.995];
 const outline=(y,theta,extraX=0,extraZ=0)=>vector(Math.cos(theta)*(rx+extraX),y,z+Math.sin(theta)*(rz+extraZ));
 const crown=surface(levels.length,36,(i,j)=>{
  const u=levels[i],theta=j/36*Math.PI*2,shape=Math.sqrt(1-Math.pow(u,power));
  const front=Math.max(0,-Math.sin(theta));
  const rib=cap?0:.0038*Math.pow(Math.max(0,1-Math.abs(Math.cos(theta))/.31),2)*Math.sin(Math.PI*u);
  return vector(Math.cos(theta)*rx*shape,base+height*u+.004*front*(1-u)+rib,z+Math.sin(theta)*rz*shape+.008*u);
 },true,vector(0,base+height,z+.008));
 mesh(root,cap?'Copa de la gorra':'Carcasa del casco industrial',crown,shell);
 const brim=surface(5,36,(row,column)=>{
  const angle=column/36*Math.PI*2,front=Math.max(0,-Math.sin(angle));
  const rimOverhang=(cap?.001:.012)+(cap?.051:.039)*Math.pow(front,3);
  const widths=[-.004,.001,rimOverhang,rimOverhang-.001,-.004],heights=[-.003,.001,-.006,-.010,-.010];
  // Sample the cross-section in reverse so the top of the visor faces the sky.
  const section=4-row;
  return outline(base+heights[section]+.002*front,angle,Math.min(widths[section],cap?.004:.012),widths[section]);
 },true);
 mesh(root,cap?'Visera curva':'Visera integrada y borde del casco',brim,shell);
 if(!cap){
  mesh(root,'Banda interior de suspensión',surface(2,36,(i,j)=>outline(base-.008+i*.005,j/36*Math.PI*2,-.003,-.003),true),liner);
  for(const side of [-1,1]){
   const bracket=mesh(root,'Anclaje lateral del casco',new THREE.BoxBufferGeometry(.009,.013,.031),shell);
   bracket.position.set(side*rx*.99,base+.013,z+.010);
   const slot=mesh(root,'Ranura lateral',new THREE.BoxBufferGeometry(.002,.003,.015),liner);
   slot.position.set(side*(rx+.005),base+.015,z+.010);
  }
 }
}

function frontAt(surfaces,x,y,fallback){
 let front=Infinity;
 for(const geometry of surfaces){
  const p=geometry.attributes.position,index=geometry.index;
  const length=index?index.count:p.count;
  for(let t=0;t<length;t+=3){
   const a=index?index.getX(t):t,b=index?index.getX(t+1):t+1,c=index?index.getX(t+2):t+2;
   const ax=p.getX(a),ay=p.getY(a),bx=p.getX(b),by=p.getY(b),cx=p.getX(c),cy=p.getY(c);
   if(x<Math.min(ax,bx,cx)||x>Math.max(ax,bx,cx)||y<Math.min(ay,by,cy)||y>Math.max(ay,by,cy))continue;
   const det=(by-cy)*(ax-cx)+(cx-bx)*(ay-cy);
   if(Math.abs(det)<1e-11)continue;
   const u=((by-cy)*(x-cx)+(cx-bx)*(y-cy))/det,v=((cy-ay)*(x-cx)+(ax-cx)*(y-cy))/det,w=1-u-v;
   if(u>=-.0001&&v>=-.0001&&w>=-.0001)front=Math.min(front,u*p.getZ(a)+v*p.getZ(b)+w*p.getZ(c));
  }
 }
 return Number.isFinite(front)?front:fallback;
}

function glasses(root,fit,style){
 const safety=style!=='glasses',tinted=style==='safety-tinted';
 const frameMaterial=material(safety?'#273840':'#343133');
 const pane=material(tinted?'#527176':'#9ec6d2',.23,{side:THREE.DoubleSide,transparent:true,depthWrite:false,opacity:tinted?.52:.20});
 const bridge=frontAt(fit.surfaces,0,-.011,-.031)-.009;
 const wide=Math.max(.070,fit.cheek*.95+.004),wrap=safety?.026:.013;
 const point=(x,y)=>vector(x,y,bridge+wrap*Math.pow(x/wide,2));
 for(const side of [-1,1]){
  const start=safety?.003:.007,end=wide,steps=13;
  const edge=(index,upper)=>{
   const u=index/(steps-1),x=side*(start+(end-start)*u),curve=Math.sin(Math.PI*u);
   const y=upper?.014+(safety?.009:.007)*curve:-(safety?.030:.024)*(.50+.50*curve)+.004*(1-u);
   return point(x,y);
  };
  mesh(root,safety?'Lente envolvente de seguridad':'Lente de la montura',surface(5,steps,(r,i)=>edge(i,false).lerp(edge(i,true),r/4)),pane);
  const top=Array.from({length:steps},(_,i)=>edge(i,true));tube(root,'Montura superior',top,safety?.0022:.0017,frameMaterial);
  if(!safety){const lower=Array.from({length:steps},(_,i)=>edge(steps-1-i,false));tube(root,'Aro de la montura',[...top,...lower,top[0]],.0015,frameMaterial);}
  const hinge=top.at(-1);
  tube(root,'Patilla de las gafas',[hinge,vector(side*(wide+.006),.013,.034),vector(side*(fit.cheek+.005),.009,.077),vector(side*(fit.cheek-.002),-.009,.100)],safety?.0027:.0019,frameMaterial);
 }
 tube(root,'Puente nasal',[point(-.012,.006),point(0,.012),point(.012,.006)],.0024,frameMaterial);
}

function mask(root,fit,style){
 const pleated=style==='surgical',fabric=material(pleated?'#8bbfcf':'#e4e5df',.92,{side:THREE.DoubleSide});
 const edging=material(pleated?'#c3dfe3':'#c5cac7',.89),elastic=material('#d9ddd8',.95);
 const rows=17,columns=25;
 const contour=Array.from({length:rows},(_,row)=>Array.from({length:columns},(_,column)=>{
  const t=row/(rows-1),u=column/(columns-1)*2-1,center=1-u*u;
  const rx=(fit.cheek-.002)*(.72+.28*Math.sin(Math.PI*t));
  const y=THREE.Math.lerp(fit.chin+.002,-.033+.013*center,t)+.018*Math.abs(u)*(1-t),x=u*rx;
  return vector(x,y,frontAt(fit.surfaces,x,y,-.014));
 }));
 const fitted=contour.map((row,rowIndex)=>row.map((point,column)=>{
  // A fabric shell bridges lips and facial creases instead of copying their relief.
  let depth=0,total=0;
  for(let r=Math.max(0,rowIndex-2);r<=Math.min(rows-1,rowIndex+2);r++){
   for(let c=Math.max(0,column-2);c<=Math.min(columns-1,column+2);c++){
    const weight=1/(1+(r-rowIndex)**2+(c-column)**2);
    depth+=contour[r][c].z*weight;total+=weight;
   }
  }
  const t=rowIndex/(rows-1),u=column/(columns-1)*2-1,center=1-u*u;
  const shape=Math.sin(Math.PI*t)*center*(pleated?.005+.0018*Math.cos(t*Math.PI*8):.016);
  return vector(point.x,point.y,Math.min(depth/total-.006,point.z+.001)-shape);
 }));
 const sample=(row,column)=>fitted[row][column];
 mesh(root,pleated?'Mascarilla con pliegues':'Mascarilla moldeada',surface(rows,columns,sample),fabric);
 for(const row of [0,rows-1])tube(root,'Costura de la mascarilla',Array.from({length:13},(_,i)=>sample(row,i*2)),.0011,edging);
 for(const side of [-1,1]){
  const column=side<0?0:columns-1;
  const upper=sample(rows-2,column),lower=sample(2,column);
  tube(root,'Sujeción de la mascarilla',[upper,vector(side*(fit.cheek+.009),-.047,.050),vector(side*(fit.cheek+.011),-.057,.084),vector(side*(fit.cheek+.006),-.077,.052),lower],.0013,elastic);
 }
}

export function createHeadgear(anchor){
 const group=new THREE.Group();group.name='Accesorios del operario';anchor.add(group);
 const slots=['Protección de cabeza','Gafas ajustadas a los ojos','Mascarilla ajustada al rostro'].map(name=>{const slot=new THREE.Group();slot.name=name;group.add(slot);return slot;});
 const clear=slot=>{
  const materials=new Set();slot.traverse(node=>{if(node.geometry)node.geometry.dispose();if(node.material)materials.add(node.material);});
  materials.forEach(value=>value.dispose());while(slot.children.length)slot.remove(slot.children[0]);
 };
 return {apply(config,fit,revision){
  const styles=[config.headwear,config.eyewear,config.facewear],recipes=[helmet,glasses,mask];
  slots.forEach((slot,index)=>{
   const style=styles[index];slot.visible=style!=='none';
   if(!slot.visible||slot.userData.revision===revision&&slot.userData.style===style)return;
   clear(slot);recipes[index](slot,fit,style);slot.userData.style=style;slot.userData.revision=revision;
  });
 },dispose(){slots.forEach(clear);anchor.remove(group);}};
}
