import room from './RoomCapture.cjs';
import {sweepHealth,windows} from './ScanRoutes.mjs';
import {directions} from './ScanCoverage.mjs';

const profileRows={room:[1,0,2],object:[1,0],wall:[1,0,2]};
export const profiles={
  room:'Recorre el perímetro. Cruza las esquinas desde otra posición. Incluye la puerta al entrar y salir.',
  object:'Rodea el objeto, con su centro a la vista. Incluye la cara posterior. Repite desde más arriba.',
  wall:'Avanza en paralelo a la fachada. Repite desde ambos lados en diagonal, incluyendo las esquinas.'
};

const mod=n=>(n+12)%12;
const turn=(from,to)=>mod(to%12-from%12+6)-6;
export const describe=i=>['Arriba','Centro','Abajo'][Math.floor(i/12)]+' · '+(i%12+1)+'/12';

// Visits survive preview thinning. Evidence belongs only to the reference
// camera of a triangulated patch. Its neighbours are not measured by proxy.
const supported=new WeakMap();
function hasDepth(m){
  if(!m?.observed?.length||!m.triangles?.length||m.visualOnly)return false;
  if(!supported.has(m)){
    const count=m.measured??m.observed.reduce((n,v)=>n+Number(v===1),0);
    const distributed=!m.tiles||m.tiles.filter(n=>n>=3).length>=4;
    supported.set(m,count>=60&&distributed&&(!Number.isInteger(m.confirmed)||m.confirmed>=12));
  }
  return supported.get(m);
}
export function depthReferences(shots,assets,model,log){
  const ids=new Set();
  const guided=log?.some(row=>row.sphere)&&new Map(log.map(row=>[row.id,row]));
  function record(index,refs,mesh){
    const id=shots[index];
    if(!id||!hasDepth(mesh)||!refs||new Set(refs).size<3)return;
    const origin=guided&&guided.get(id);
    if(origin?.sphere){
      // A rotation-only panorama can fool even a well-supported local fit.
      // Require actual support from another recorded station of this zone.
      const another=refs.some(i=>{
        const other=guided.get(shots[i]);
        return other?.sphere&&other.aim?.[0]===origin.aim?.[0]&&other.sphere[0]!==origin.sphere[0];
      });
      if(!another)return;
    }
    ids.add(id);
  }
  if(model?.registration||guided&&model?.groups){
    for(const group of model.groups)for(const m of group)record(m.index,m.refs,m);
  }else{
    for(const [i,k] of windows(shots).entries())record(i+1,[i,i+1,i+2],assets.get(k));
  }
  return ids;
}

// Compare a bounded luminance sample after removing exposure offset. An
// angular change alone never counts as evidence of surface depth.
export function usefulChange(a,b){
  if(!a||!b||a.length!==b.length||!a.length)return false;
  let sumA=0,sumB=0,sumAA=0,sumAB=0,n=0;
  for(let k=0;k<a.length;k+=7){
    sumA+=a[k];sumB+=b[k];sumAA+=a[k]*a[k];sumAB+=a[k]*b[k];n++;
  }
  // Camera autoexposure changes both gain and offset. A fit with almost
  // no residual structure is still the same view, even with a new histogram.
  const variance=sumAA-sumA*sumA/n;
  const gain=variance>n?Math.max(.45,Math.min(2.2,(sumAB-sumA*sumB/n)/variance)):1;
  const shift=(sumB-gain*sumA)/n;
  let changed=0;
  for(let k=0;k<a.length;k+=7)if(Math.abs(b[k]-gain*a[k]-shift)>10)changed++;
  return changed>=n*.08;
}

export function zoneEvidence(log,zone,assets,measured){
  const {counts,seen}=room.coverage(log,zone),state=new Uint8Array(36);
  const first=[],depth=new Set(),different=new Set();
  for(const {id,aim} of log){
    if(aim?.[0]!==zone)continue;
    const i=aim[1],entry=assets.get(id);
    if(!entry?.pixels||!(entry.detail>=3)||entry.quality?.bright>.48||entry.quality?.dark>.48)continue;
    if(measured.has(id))depth.add(i);
    if(!first[i])first[i]=entry.pixels;
    else if(!different.has(i)&&usefulChange(first[i],entry.pixels))different.add(i);
  }
  for(let i=0;i<36;i++){
    state[i]=different.has(i)&&depth.has(i)?3:different.has(i)?2:counts[i]?1:0;
  }
  return {state,counts,seen};
}

export function sectorPlan(state,current,profile='room'){
  const rows=profileRows[profile]||profileRows.room;
  const columns=profile==='wall'?[0,1,11]:Array.from({length:12},(_,i)=>i);
  const cells=rows.flatMap(r=>columns.map(c=>12*r+c));
  const pending=cells.filter(k=>state[k]<3);
  const row=Math.floor(current/12);
  // Cover unseen directions first. Take a second view when already at a
  // visited sector, then move on while triangulation finishes.
  const priority=k=>{
    if(k===current&&state[k]<2)return -2;
    const dist=turn(current,k);
    return state[k]*100+(Math.floor(k/12)===row?0:15+rows.indexOf(Math.floor(k/12)))+
      Math.abs(dist)+(dist<0 ? .25:0);
  };
  const target=pending.sort((a,b)=>priority(a)-priority(b))[0];
  const direction=target==null?null:turn(current,target);
  let advice;
  if(target==null)advice='Revisa el mapa 360° o cambia de zona';
  else if(Math.floor(target/12)<row)advice=profile==='object'?'↑ Repite la vuelta desde arriba':'↑ Incluye la parte alta';
  else if(Math.floor(target/12)>row)advice=Math.floor(target/12)===2?'↓ Incluye el suelo':'↓ Vuelve al centro';
  else if(direction)advice=(direction<0?'← ':'→ ')+(profile==='object'?'Rodea el objeto':profile==='wall'?'Toma una diagonal':'Avanza en arco')+' · '+(target%12+1)+'/12';
  else if(!state[current])advice=profile==='object'?'Centra el objeto en la toma':profile==='wall'?'Incluye una esquina':'Incluye un borde en la toma';
  else advice=state[current]===1?'→ Da un paso lateral con el mismo borde':'Cambia de ángulo para ver detrás';
  return {cells,target,advice,confirmed:cells.length-pending.length,useful:cells.filter(k=>state[k]===2).length};
}

// A provisional window can be photographed and stored before the cameras
// are registered. Never infer a geometric link from similarity or motion.
export function linkState(shots,assets,end=shots.length,joined,model){
  // An exposure still waiting for its worker cannot resolve the previous gap.
  const last=end-1;
  let checked=end;
  while(checked>=4&&!assets.get(shots.slice(checked-3,checked).join(':')))checked--;
  if(!sweepHealth(shots,assets,checked).lost)return null;
  let anchor;
  for(let i=checked-3;i>=2;i--){
    const part=assets.get(shots.slice(i-2,i+1).join(':'));
    if(hasDepth(part)){anchor=i-1;break;}
  }
  const spans=indices=>indices.includes(anchor)&&indices.includes(last);
  const recovered=anchor!=null&&(joined?.indices&&spans(joined.indices)||
    model?.registration?.some(group=>spans(group.stations.map(s=>s.index))));
  return {anchor,provisional:!recovered};
}

export function repairHint({yaw,pitch}){
  if(Math.abs(pitch)>=60)return pitch>0?'↑ Mira hacia arriba desde otro punto':'↓ Mira hacia abajo desde otro punto';
  const vertical=pitch>0?' y arriba':pitch<0?' y abajo':'';
  if(Math.abs(yaw)>=150)return '↶ Recorre un arco hacia atrás'+vertical;
  if(yaw)return (yaw<0?'← Izquierda':'→ Derecha')+' '+Math.abs(yaw)+'°'+vertical;
  return pitch?pitch>0?'↑ Apunta más arriba':'↓ Apunta más abajo':'→ Desplázate de lado frente a la referencia';
}

// Give a relative cue only when both sectors belong to the same zone.
// Quantization is explicit. The compass cannot establish camera translation.
export function goalCue(goal,aim,zone,current,profile='room'){
  if(!aim||aim[0]!==zone||current==null)return repairHint(goal);
  const yaw=goal.yaw+30*turn(current,aim[1]);
  const remaining=((yaw+540)%360)-180;
  const row=i=>1-Math.floor(i/12);
  const pitch=profile==='object'?goal.pitch:
    Math.max(-1,Math.min(1,row(aim[1])+Math.sign(goal.pitch)))-row(current);
  if(Math.abs(remaining)>15)return repairHint({yaw:remaining,pitch:0});
  if(pitch)return pitch>0?'↑ Sube el encuadre':'↓ Baja el encuadre';
  return '→ Da un paso lateral con un borde común';
}

// Convert a mid-step direction into the local frame of the original camera
// before inserting new views. Station numbers change after editing.
export function anchorDirection(pose,anchor,{yaw,pitch}){
  const a=yaw*Math.PI/180,b=pitch*Math.PI/180;
  const d=[Math.sin(a)*Math.cos(b),Math.sin(b),-Math.cos(a)*Math.cos(b)];
  const world=pose.basis.map(row=>row.reduce((s,v,i)=>s+v*d[i],0));
  const local=[0,1,2].map(i=>anchor.basis.reduce((s,row,j)=>s+row[i]*world[j],0));
  let best=-Infinity,choice;
  for(const dir of directions){
    const h=dir.yaw*Math.PI/180,v=dir.pitch*Math.PI/180;
    const score=(local[0]*Math.sin(h)-local[2]*Math.cos(h))*Math.cos(v)+local[1]*Math.sin(v);
    if(score>best){best=score;choice=dir;}
  }
  return choice;
}
