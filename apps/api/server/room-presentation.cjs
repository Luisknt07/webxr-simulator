'use strict';
const {randomUUID}=require('node:crypto');
const {ApiError}=require('./validation');
const schema=require('../../../packages/tools/collaboration/shared/workshop.cjs');

// One presenter per room. The monitor's pose survives stopping a presentation;
// the capture lease and track SID never survive leaving or a new media session.
class RoomPresentation {
 constructor(voice){this.voice=voice;this.media=voice.media;this.studio=voice.studio;this.db=this.studio.db;this.retiring=new Map();if(this.db){this.db.exec(`CREATE TABLE IF NOT EXISTS studio_room_presentations(
  room_id TEXT PRIMARY KEY REFERENCES studio_rooms(id) ON DELETE CASCADE,
  presenter_id TEXT, share_id TEXT, track_sid TEXT, started_at INTEGER,
  position TEXT, quaternion TEXT, panel_id TEXT)`);
  if(!this.db.prepare('PRAGMA table_info(studio_room_presentations)').all().some(column=>column.name==='panel_id'))this.db.exec('ALTER TABLE studio_room_presentations ADD COLUMN panel_id TEXT');
 }}
 row(roomId){const row=this.db.prepare('SELECT * FROM studio_room_presentations WHERE room_id=?').get(roomId);if(row&&row.presenter_id&&(!this.voice.members(roomId).includes(row.presenter_id)||!row.track_sid&&this.media.now()-row.started_at>30000)){this.clear(roomId,row.presenter_id);const task=this.voice.queue(roomId,()=>{if(!this.media.closed)return this.voice.updatePermission(roomId,row.presenter_id);}).catch(()=>{});this.media.pending.add(task);task.finally(()=>this.media.pending.delete(task));return this.row(roomId);}return row;}
 state(roomId){const row=this.row(roomId);return{presenterId:row&&row.presenter_id||null,shareId:row&&row.share_id||null,trackSid:row&&row.track_sid||null,monitor:row&&row.position?{position:JSON.parse(row.position),quaternion:JSON.parse(row.quaternion),...(row.panel_id?{panelId:row.panel_id}:{})}:null};}
 allowed(roomId,userId){const row=this.row(roomId);return!!row&&row.presenter_id===userId||this.retiring.has(roomId+':'+userId);}
 bump(roomId){this.voice.row(roomId);this.db.prepare('UPDATE studio_room_voice SET revision=revision+1 WHERE room_id=?').run(roomId);}
 clear(roomId,userId){this.retiring.delete(roomId+':'+userId);const result=this.db.prepare('UPDATE studio_room_presentations SET presenter_id=NULL,share_id=NULL,track_sid=NULL,started_at=NULL WHERE room_id=? AND presenter_id=?').run(roomId,userId);if(result.changes)this.bump(roomId);}
 usesMonitor(roomId, panelId) {
  return Boolean(this.db.prepare('SELECT 1 FROM studio_room_presentations WHERE room_id=? AND panel_id=? AND presenter_id IS NOT NULL').get(roomId,panelId));
 }
 moveMonitor(roomId, {id,position,quaternion}) {
  this.db.prepare('UPDATE studio_room_presentations SET position=?,quaternion=? WHERE room_id=? AND panel_id=?')
   .run(JSON.stringify(position),JSON.stringify(quaternion),roomId,id);
 }
 removeMonitor(roomId, panelId) {
  const result=this.db.prepare('UPDATE studio_room_presentations SET position=NULL,quaternion=NULL,panel_id=NULL WHERE room_id=? AND panel_id=? AND presenter_id IS NULL')
   .run(roomId,panelId);
  if(result.changes)this.bump(roomId);
 }
 pose(data){const value=data&&data.monitor;if(!value||!Array.isArray(value.position)||value.position.length!==3||value.position.some(n=>!Number.isFinite(n)||Math.abs(n)>10000)||!Array.isArray(value.quaternion)||value.quaternion.length!==4||value.quaternion.some(n=>!Number.isFinite(n))||Math.abs(Math.hypot(...value.quaternion)-1)>.01)throw new ApiError(400,'La posición del monitor no es válida.');return{position:JSON.stringify(value.position),quaternion:JSON.stringify(value.quaternion)};}
 target(room, requestedId, previousId) {
  const movable = schema.ROOM_PRESENTATION_MONITOR_ID;
  if (requestedId === movable) return movable;
  const workshop = this.studio.workshop, candidates = new Map();
  for (const [id, config] of workshop.projectPanels(room).surfaces) {
   if (schema.surfaces.parseId(id)?.kind === 'browser') candidates.set(id, schema.projectItem(id, config, room.host_id));
  }
  for (const item of workshop.read(room.id).items) {
   const authored = candidates.get(item.id);
   if (!schema.surfaces.parseId(item.id) || authored && authored.startUrl === item.startUrl) candidates.set(item.id, item);
  }
  if (requestedId != null && requestedId !== '') {
   if (!schema.isPresentationTarget(candidates.get(requestedId))) throw new ApiError(400,'Selecciona un monitor web o de presentación de esta sala.');
   return requestedId;
  }
  if (previousId === movable || schema.isPresentationTarget(candidates.get(previousId))) return previousId;
  const eligible = [...candidates.values()].filter(schema.isPresentationTarget);
  const authored = eligible.filter(item => schema.surfaces.parseId(item.id));
  return (authored.find(item => item.type === 'presentation') || authored[0] || eligible[0])?.id || movable;
 }

 placement(room, data, row, relocate = false) {
  const movable = schema.ROOM_PRESENTATION_MONITOR_ID;
  const requestedId = relocate && (data.panelId == null || data.panelId === '') ? movable : data.panelId;
  const panelId = this.target(room, requestedId, row?.panel_id);
  let pose = !relocate && row?.position ? {position:row.position,quaternion:row.quaternion} : this.pose(data);
  if (panelId === movable) {
   const monitor = this.studio.workshop.placePresentationMonitor(room, {
    position:JSON.parse(pose.position), quaternion:JSON.parse(pose.quaternion)
   }, relocate);
   pose = this.pose({monitor});
  }
  return {...pose, panelId};
 }
 async apply(user,room,data){
  const row=this.row(room.id),action=data.action,creator=room.host_id===user.id;
  if(action==='screen-place'){
   if(!creator&&(!row||row.presenter_id!==user.id))throw new ApiError(403,'Solo el creador o el presentador puede colocar el monitor.');
   const {position, quaternion, panelId}=this.placement(room,data,row,true);
   this.db.prepare('INSERT INTO studio_room_presentations(room_id,position,quaternion,panel_id) VALUES(?,?,?,?) ON CONFLICT(room_id) DO UPDATE SET position=excluded.position,quaternion=excluded.quaternion,panel_id=excluded.panel_id').run(room.id,position,quaternion,panelId);this.bump(room.id);return;
  }
  if(action==='screen-on'){
   if(row&&row.presenter_id)throw new ApiError(409,'Ya hay una presentación en curso. Espera a que termine.','screen_in_use');
   if(this.retiring.has(room.id+':'+user.id))throw new ApiError(409,'La presentación anterior está terminando. Intenta de nuevo.','screen_stopping');
   const {position, quaternion, panelId}=this.placement(room,data,row),shareId=randomUUID();
   this.db.prepare('INSERT INTO studio_room_presentations(room_id,presenter_id,share_id,started_at,position,quaternion,panel_id) VALUES(?,?,?,?,?,?,?) ON CONFLICT(room_id) DO UPDATE SET presenter_id=excluded.presenter_id,share_id=excluded.share_id,track_sid=NULL,started_at=excluded.started_at,position=excluded.position,quaternion=excluded.quaternion,panel_id=excluded.panel_id').run(room.id,user.id,shareId,this.media.now(),position,quaternion,panelId);
   try{await this.voice.updatePermission(room.id,user.id);}catch(error){this.clear(room.id,user.id);throw error;}this.bump(room.id);return;
  }
  if(!row||!row.presenter_id||data.shareId!==row.share_id)return;
  if(action==='screen-ready'){
   if(row.presenter_id!==user.id)throw new ApiError(403,'Solo puedes publicar tu propia pantalla.');
   if(typeof data.trackSid!=='string'||!/^TR_[A-Za-z0-9_-]{5,100}$/.test(data.trackSid))throw new ApiError(400,'La pista de presentación no es válida.');
   const participant=await this.media.rpc(room.id,'GetParticipant',{identity:user.id},true);if(!(participant&&participant.tracks||[]).some(t=>t.sid===data.trackSid&&['SCREEN_SHARE',3].includes(t.source)))throw new ApiError(409,'La pista de pantalla todavía no está publicada.');
   this.db.prepare('UPDATE studio_room_presentations SET track_sid=? WHERE room_id=? AND share_id=?').run(data.trackSid,room.id,row.share_id);this.bump(room.id);return;
  }
  if(action==='screen-off'){
   if(row.presenter_id!==user.id&&!creator)throw new ApiError(403,'Solo el presentador o el creador puede detener la presentación.');
   this.clear(room.id,row.presenter_id);
   try{
    const participant=await this.media.rpc(room.id,'GetParticipant',{identity:row.presenter_id},true),tracks=(participant&&participant.tracks||[]).filter(t=>['SCREEN_SHARE',3].includes(t.source));
    // A forced source-permission removal can overtake the receiver's ontrack
    // callback. Mute immediately, let the presenter unpublish, then revoke.
    if(tracks.length){this.retiring.set(room.id+':'+row.presenter_id,{roomId:room.id,userId:row.presenter_id,sids:new Set(tracks.map(t=>t.sid)),deadline:this.media.now()+10000});for(const track of tracks)if(!track.muted)await this.media.rpc(room.id,'MutePublishedTrack',{identity:row.presenter_id,track_sid:track.sid,muted:true},true);}
    await this.voice.updatePermission(room.id,row.presenter_id);
   }catch(error){this.retiring.delete(room.id+':'+row.presenter_id);await this.media.rpc(room.id,'RemoveParticipant',{identity:row.presenter_id},true);throw error;}
  }
 }
 async unpublished(roomId,userId,trackSid){return this.voice.queue(roomId,async()=>{const key=roomId+':'+userId,retiring=this.retiring.get(key);let changed=false;if(retiring&&retiring.sids.delete(trackSid)){changed=true;if(!retiring.sids.size)this.retiring.delete(key);}const row=this.row(roomId);if(row&&row.presenter_id===userId&&row.track_sid===trackSid){this.clear(roomId,userId);changed=true;}if(changed)await this.voice.updatePermission(roomId,userId);});}
 audit(){for(const [key,entry]of this.retiring)if(entry.deadline<=this.media.now()&&!entry.checking){entry.checking=true;const task=this.voice.queue(entry.roomId,async()=>{if(this.media.closed||this.retiring.get(key)!==entry)return;try{const participant=await this.media.rpc(entry.roomId,'GetParticipant',{identity:entry.userId},true),stillPublished=(participant&&participant.tracks||[]).some(t=>entry.sids.has(t.sid));if(stillPublished)await this.media.rpc(entry.roomId,'RemoveParticipant',{identity:entry.userId},true);this.retiring.delete(key);if(!stillPublished)await this.voice.updatePermission(entry.roomId,entry.userId);}finally{entry.checking=false;}}).catch(()=>{});this.media.pending.add(task);task.finally(()=>this.media.pending.delete(task));}}
}
module.exports=RoomPresentation;
