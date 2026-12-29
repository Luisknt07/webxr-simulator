'use strict';

// Keep only changed, immutable packets. Positions are relative to the sheet,
// so undoing on one canvas never reorders marks on a different canvas.
const scope=s=>s.boardId?'board:'+s.boardId:s.surface?'surface:'+s.surface:'air';
const marks=(items,key)=>items.filter(s=>s.kind==='stroke'&&scope(s)===key);
const packets=(list,predicate)=>list.flatMap((s,index)=>predicate(s)?[{s,index}]:[]);
const {channel}=require('./canvas-layers.cjs');
const group=(a,b)=>b&&a.strokeGroup&&a.strokeGroup===b.strokeGroup&&a.ownerId===b.ownerId&&a.surface===b.surface&&(a.paintLayer||1)===(b.paintLayer||1)&&
 channel(a)===channel(b)&&a.mask===b.mask;

class InkHistory {
 constructor(limit=Infinity){
  this.layers=new Map();
  this.limit=limit;
 }
 layer(key){
  if(!this.layers.has(key))this.layers.set(key,{past:[],future:[]});
  return this.layers.get(key);
 }
 record(action,data,before,after){
  if(action==='edit-layers'){
   const key='board:'+data.id,old=marks(before,key),next=marks(after,key);
   const original=new Set(old),updated=new Set(next);
   const {past,future}=this.layer(key);
   const from=before.find(b=>b.id===data.id).layers,to=after.find(b=>b.id===data.id).layers;
   const removed=packets(old,s=>!updated.has(s)),added=packets(next,s=>!original.has(s));
   if(!removed.length&&!added.length&&JSON.stringify(from)===JSON.stringify(to))return;
   past.push({added,removed,boardId:data.id,from,to,selected:data.active??data.layer,next:data.selected});
   future.length=0;if(past.length>this.limit)past.shift();
   return;
  }
  if(action==='restore-local-drawings'){this.layers.clear();return;}
  if(action==='open-artwork'&&!data.board){this.layers.delete('surface:'+data.target);return;}
  const created=action==='create';
  if(created?data.item?.kind!=='stroke':!['delete','clear-board','edit-note'].includes(action))return;
  const target=created?after.at(-1):before.find(s=>s.id===data.id);
  if(!target)return;
  if(action==='delete'&&target.kind==='board')this.layers.delete('board:'+target.id);
  if(target.kind!=='stroke'&&action!=='clear-board')return;
  const key=action==='clear-board'?'board:'+data.id:scope(target);
  const removed=created?[]:packets(marks(before,key),s=>action==='clear-board'||s.id===target.id||action==='delete'&&group(s,target));
  const added=created?[{s:target,index:marks(after,key).length-1}]:
   action==='edit-note'?packets(marks(after,key),s=>s.id===target.id):[];
  if(!added.length&&!removed.length)return;
  const {past,future}=this.layer(key),last=past.at(-1);
  future.length=0;
  if(created&&last&&!last.boardId&&!last.removed.length&&group(target,last.added[0].s))last.added.push(...added);
  else past.push({added,removed});
  if(past.length>this.limit)past.shift();
 }
 // Plan before persistence. Move the history cursor only after the save commits.
 plan(items,key,redo,owner){
  if(key==='surface'){
   const last=items.slice().reverse().find(s=>s.surface&&s.ownerId===owner);
   if(!last)return null;
   key=scope(last);
  }
  const layer=this.layers.get(key),stack=redo?layer?.future:layer?.past;
  const ink=marks(items,key);
  let change=stack?.at(-1);
  if(!change&&!redo){
   const last=ink.slice().reverse().find(s=>s.ownerId===owner);
   if(last)change={added:packets(ink,s=>s===last||group(s,last)),removed:[]};
  }
  if(!change)return null;
  const drop=redo?change.removed:change.added,put=redo?change.added:change.removed;
  const ids=new Set(drop.map(p=>p.s.id)),current=new Map(ink.map(s=>[s.id,s]));
  if(drop.some(({s})=>current.get(s.id)?.revision!==s.revision)||
     put.some(({s})=>current.has(s.id)&&!ids.has(s.id)))throw Error('La obra cambió en otra sesión.');
  const next=ink.filter(s=>!ids.has(s.id));
  for(const {index,s} of put)next.splice(index,0,s);
  // Preserve unrelated tools and other boards in their original order.
  const result=[];
  let cursor=0;
  for(const s of items){
   if(s.kind!=='stroke'||scope(s)!==key)result.push(s);
   else if(cursor<next.length)result.push(next[cursor++]);
  }
  for(;cursor<next.length;cursor++)result.push(next[cursor]);
  if(change.boardId){
   const index=result.findIndex(s=>s.id===change.boardId);
   if(index<0)throw Error('El lienzo ya no está disponible.');
   const board=result[index];
   // Never replace a newer layer stack or strand a collaborator's ink.
   const expected=redo?change.from:change.to,restored=redo?change.to:change.from;
   if(JSON.stringify(board.layers)!==JSON.stringify(expected))throw Error('Las capas cambiaron en otra sesión.');
   const allowed=new Set(restored?.map(l=>l.id)||['base']);
   if(next.some(s=>!allowed.has(channel(s))))throw Error('La capa ya contiene otras pinceladas.');
   result[index]={...board,layers:redo?change.to:change.from,revision:board.revision+1};
  }
  return {items:result,drop,put,selected:redo?change.next:change.selected,commit:()=>{
   stack?.pop();
   const destination=this.layer(key)[redo?'past':'future'];
   destination.push(change);
   if(destination.length>this.limit)destination.shift();
  }};
 }
}
module.exports=InkHistory;
