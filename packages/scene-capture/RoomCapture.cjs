'use strict';
// Originals in IndexedDB, working keyframes on the phone, larger batches on Studio.
const previewLimit=160,workstationLimit=640,archiveLimit=8000;
const photoBytes=1024**3-4194304,archiveBytes=1536*1048576,routeVideoBytes=512*1048576;
const turns=12,rows=3;
const rad=Math.PI/180;
function viewDirection({alpha,beta,gamma}){
  if(![alpha,beta,gamma].every(Number.isFinite))return;
  // Rear optical axis is device -Z, independent of display rotation.
  const a=alpha*rad,b=beta*rad,g=gamma*rad;
  const x=-Math.cos(a)*Math.sin(g)-Math.sin(a)*Math.sin(b)*Math.cos(g);
  const y=-Math.sin(a)*Math.sin(g)+Math.cos(a)*Math.sin(b)*Math.cos(g);
  return {yaw:Math.hypot(x,y)>.14?Math.atan2(x,y)/rad:null,
    pitch:Math.asin(-Math.cos(b)*Math.cos(g))/rad};
}
function sectorOf({pitch,yaw},origin){
  const col=(Math.round((yaw-origin)*turns/360)%turns+turns)%turns;
  return (pitch>21?0:pitch< -21?2:1)*turns+col;
}
function validAim(aim){
  return Array.isArray(aim)&&aim.length===2&&Number.isInteger(aim[0])&&aim[0]>0&&aim[0]<=archiveLimit&&
    Number.isInteger(aim[1])&&aim[1]>=0&&aim[1]<rows*turns;
}
// A separate, optional record keeps older [zone, sector] backups readable.
// [station, yaw, pitch, roll, horizontal & vertical fields] in degrees.
function validSphere(s){
  return Array.isArray(s)&&s.length===6&&s.every(Number.isFinite)&&
    Number.isInteger(s[0])&&s[0]>0&&s[0]<=archiveLimit&&
    Math.abs(s[1])<=180&&Math.abs(s[2])<=90&&Math.abs(s[3])<=180&&
    s[4]>=18&&s[4]<=125&&s[5]>=18&&s[5]<=150;
}
function coverage(log,zone){
  const counts=new Uint16Array(turns*rows);
  for(const {aim} of log)if(aim?.[0]===zone)counts[aim[1]]++;
  const complete=counts.reduce((sum,n)=>sum+(n>=2),0);
  return {counts,complete,seen:counts.reduce((sum,n)=>sum+(n>0),0)};
}
function originalIds(route){return route.log?route.log.map(item=>item.id):route.shots;}
function byteSize(entry){return entry.file.size+(entry.enhanced?.file.size||0);}
function difference(a,b){
  if(!a||!b)return 16;
  let sum=0,mean=0;
  for(let k=0;k<a.length;k+=16)mean+=a[k]-b[k];
  mean*=16/a.length;
  for(let k=0;k<a.length;k+=16)sum+=Math.abs(a[k]-b[k]-mean);
  return sum*16/a.length;
}
// Thin in small batches. Protect the live tail, changes of direction, repairs,
// isolated sectors and the endpoints. Never delete or renumber a source file.
function compact(route,assets,inserted){
  const keys=route.shots;
  if(keys.length<=previewLimit)return [];
  const index=new Map(route.log.map((r,i)=>[r.id,i]));
  const cells=keys.map(k=>route.log[index.get(k)].aim?.join('/'));
  const byCell=new Map();
  for(const cell of cells)byCell.set(cell,(byCell.get(cell)||0)+1);
  const candidates=[];
  for(let i=2;i<keys.length-10;i++){
    if(keys[i]===inserted||keys[i]===route.goal?.anchor||keys[i]===route.goal?.tail||keys[i]===route.lastGoal?.anchor)continue;
    const prev=assets.get(keys[i-1]),item=assets.get(keys[i]),next=assets.get(keys[i+1]);
    const cell=cells[i],gap=index.get(keys[i+1])-index.get(keys[i-1]);
    const change=Math.min(difference(item?.pixels,prev?.pixels),difference(item?.pixels,next?.pixels));
    const importance=cell&&byCell.get(cell)<=2?10000:cell&&cell!==cells[i-1]&&cell!==cells[i+1]?100:0;
    const repair=assets.get(keys.slice(i-1,i+2).join(':'))?.patch?10000:0;
    candidates.push({i,cost:(route.masks?.[keys[i]]?30000:0)+importance+repair+change+3*gap+Math.min(32,item?.detail||0)*.3});
  }
  candidates.sort((a,b)=>a.cost-b.cost);
  const skipped=new Set();
  for(const {i,cost} of candidates){
    if(skipped.has(i+1)||skipped.has(i-1))continue;
    const cell=cells[i];
    if(skipped.size&&(cost>=10000||cell&&byCell.get(cell)<=2))continue;
    skipped.add(i);byCell.set(cell,byCell.get(cell)-1);
    if(skipped.size>=20)break;
  }
  route.shots=keys.filter((_,i)=>!skipped.has(i));
  return [...skipped].map(i=>keys[i]);
}
// Keep the order, endpoints and the overall frame spacing. Swap a nearby
// redundant sample for an under-represented direction when reopening a ZIP.
function spread(length,limit,aims){
  const count=Math.min(length,limit);
  const picks=Array.from({length:count},(_,i)=>Math.round(i*(length-1)/Math.max(1,count-1)));
  if(length<=limit||!aims?.length||count<3)return picks;
  const keys=aims.map(a=>a?.join('/'));
  const groups=new Map(),selected=new Set(picks),uses=new Map();
  keys.forEach((key,i)=>{
    if(!key)return;
    if(!groups.has(key))groups.set(key,[]);
    groups.get(key).push(i);
    if(selected.has(i))uses.set(key,(uses.get(key)||0)+1);
  });
  const stride=(length-1)/(count-1);
  for(const n of [1,2])for(const [key,indices] of groups){
    if((uses.get(key)||0)>=n)continue;
    let best,dist=Infinity;
    for(const i of indices){
      if(selected.has(i))continue;
      const at=Math.round(i/stride);
      for(let j=Math.max(1,at-1);j<=Math.min(count-2,at+1);j++){
        const old=picks[j];
        if(i<=picks[j-1]||i>=picks[j+1]||keys[old]&&(uses.get(keys[old])||0)<=n)continue;
        if(Math.abs(old-i)<dist){dist=Math.abs(old-i);best={i,j,old};}
      }
    }
    if(!best)continue;
    const {i,j,old}=best;
    selected.delete(old);selected.add(i);picks[j]=i;
    if(keys[old])uses.set(keys[old],uses.get(keys[old])-1);
    uses.set(key,(uses.get(key)||0)+1);
  }
  return picks;
}
function restoreSelection(length,aims,materials){
  const active=materials?.working;
  if(active==null)return spread(length,previewLimit,aims);
  if(!Array.isArray(active)||active.length<1||active.length>previewLimit||
     active.some((n,i)=>!Number.isInteger(n)||n<0||n>=length||i>0&&n<=active[i-1]))
    throw Error('El ZIP contiene una selección de cámaras no válida.');
  return active;
}
module.exports={restoreSelection,previewLimit,workstationLimit,archiveLimit,photoBytes,archiveBytes,routeVideoBytes,turns,rows,
  viewDirection,sectorOf,validAim,validSphere,coverage,originalIds,byteSize,compact,spread};
