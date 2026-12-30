'use strict';

const {ApiError}=require('./validation');
const {layoutFor,modes}=require('../../../packages/tools/collaboration/shared/meeting-seats.cjs');

// One allocation per room, independent of project saves and the media channel.
// All reads, reconciliation and writes run synchronously on the Studio DB.
function createMeetingPlan(db,defaultLimit,maxLimit){
  db.exec(`CREATE TABLE IF NOT EXISTS studio_meetings (
    room_id TEXT PRIMARY KEY REFERENCES studio_rooms(id) ON DELETE CASCADE,
    plan TEXT NOT NULL
  )`);
  const get=db.prepare('SELECT plan FROM studio_meetings WHERE room_id=?');
  const save=db.prepare('INSERT INTO studio_meetings VALUES(?,?) ON CONFLICT(room_id) DO UPDATE SET plan=excluded.plan');
  const limits=[...new Set([defaultLimit,10,20,50,60])].filter(n=>n<=maxLimit).sort((a,b)=>a-b);
  function limit(room,fallback=defaultLimit){
    const row=get.get(room.id);
    return row?Math.min(maxLimit,JSON.parse(row.plan).limit):fallback;
  }
  function sync(room,online,actor,command){
    if(room.room_id!=='hall')return;
    const previous=get.get(room.id)?.plan;
    if(!previous){
      const state=JSON.parse(room.state);
      if(!state.lobby||state.museum||state.practice)return;
    }
    const plan=previous?JSON.parse(previous):{mode:'auto',limit:defaultLimit,revision:0,indices:{}};
    plan.limits=limits;
    plan.limit=Math.min(plan.limit,maxLimit);
    plan.count=online.length;
    if(command){
      if(!online.includes(actor))throw new ApiError(403,'Únete de nuevo a la sala.');
      if(command.action==='configure'){
        if(actor!==room.host_id)throw new ApiError(403,'Solo el anfitrión puede configurar la sala.');
        if(!modes.includes(command.mode)||!limits.includes(command.limit))throw new ApiError(400,'Configuración de sala inválida.');
        if(command.limit<online.length)throw new ApiError(409,'El aforo es menor que el grupo conectado.');
        plan.mode=command.mode;plan.limit=command.limit;
      }else if(!['sit','stand','present','change'].includes(command.action))throw new ApiError(400,'Acción de mesa inválida.');
    }
    const layout=layoutFor(online.length,plan.mode),size=layout.seats.length;
    const indices={},busy=new Set();
    if(!online.includes(plan.presenter))delete plan.presenter;
    // Reserve existing chairs first. Only re-seat overflow when shrinking.
    // A deliberate stand (-1) survives changes in attendance.
    for(const id of online){
      const index=plan.indices[id];
      if(index===-1||Number.isInteger(index)&&index>=0&&index<size&&!busy.has(index)){
        indices[id]=index;
        if(index>=0)busy.add(index);
      }
    }
    const free=(start=0)=>{
      for(let i=0;i<size;i++)if(!busy.has((start+i)%size))return (start+i)%size;
      return -1;
    };
    for(const id of online){
      if(indices[id]!==undefined)continue;
      if(online.length<5&&plan.mode==='auto'&&plan.indices[id]===undefined)continue;
      indices[id]=free();busy.add(indices[id]);
    }
    if(command&&command.action!=='configure'){
      const {action,index}=command;
      if(action==='present'){
        if(plan.presenter&&plan.presenter!==actor)throw new ApiError(409,'Ya hay una persona en el atril.');
        plan.presenter=actor;indices[actor]=-1;
      }else{
        if(plan.presenter===actor)delete plan.presenter;
        if(action==='stand')indices[actor]=-1;
        else{
          const slot=action==='change'?free((indices[actor]??-1)+1):index;
          if(slot===-1&&action==='change')throw new ApiError(409,'Todos los demás puestos están ocupados.');
          if(!Number.isInteger(slot)||slot<0||slot>=size)throw new ApiError(400,'Puesto inválido.');
          if(busy.has(slot)&&indices[actor]!==slot)throw new ApiError(409,'Este puesto está ocupado. Selecciona otra silla.');
          indices[actor]=slot;
        }
      }
    }
    plan.indices=indices;
    if(JSON.stringify(plan)!==previous){
      plan.revision++;
      save.run(room.id,JSON.stringify(plan));
    }
    return plan;
  }
  return {limit,sync};
}

module.exports={createMeetingPlan};
