'use strict';
const {ApiError}=require('./validation');
const RoomPresentation=require('./room-presentation.cjs');

// Each member controls their own microphone. Only the room's creator can mute
// somebody else; site administration never grants that room privilege.
class RoomVoice {
 constructor(media){
  this.media=media;this.studio=media.studio;this.changes=new Map();
  if(this.studio.db)this.studio.db.exec(`CREATE TABLE IF NOT EXISTS studio_room_voice (
   room_id TEXT PRIMARY KEY REFERENCES studio_rooms(id) ON DELETE CASCADE,
   speaker_id TEXT, requests TEXT NOT NULL DEFAULT '[]', revision INTEGER NOT NULL DEFAULT 0);
   CREATE TABLE IF NOT EXISTS studio_room_microphones (
   room_id TEXT NOT NULL REFERENCES studio_rooms(id) ON DELETE CASCADE,
   user_id TEXT NOT NULL REFERENCES studio_users(id) ON DELETE CASCADE,
   enabled INTEGER NOT NULL DEFAULT 0, authorized INTEGER NOT NULL DEFAULT 0, PRIMARY KEY(room_id,user_id));
   CREATE TABLE IF NOT EXISTS studio_room_cameras (
   room_id TEXT NOT NULL REFERENCES studio_rooms(id) ON DELETE CASCADE,
   user_id TEXT NOT NULL REFERENCES studio_users(id) ON DELETE CASCADE,
   enabled INTEGER NOT NULL DEFAULT 0, authorized INTEGER NOT NULL DEFAULT 0, PRIMARY KEY(room_id,user_id))`);
  if(this.studio.db&&!this.studio.db.prepare('PRAGMA table_info(studio_room_cameras)').all().some(row=>row.name==='authorized'))this.studio.db.exec('ALTER TABLE studio_room_cameras ADD COLUMN authorized INTEGER NOT NULL DEFAULT 0');
  if(this.studio.db&&!this.studio.db.prepare('PRAGMA table_info(studio_room_microphones)').all().some(row=>row.name==='authorized'))this.studio.db.exec('ALTER TABLE studio_room_microphones ADD COLUMN authorized INTEGER NOT NULL DEFAULT 0; UPDATE studio_room_microphones SET authorized=enabled');
  this.presentation=new RoomPresentation(this);
 }
 row(roomId){this.studio.db.prepare('INSERT OR IGNORE INTO studio_room_voice(room_id) VALUES(?)').run(roomId);return this.studio.db.prepare('SELECT * FROM studio_room_voice WHERE room_id=?').get(roomId);}
 members(roomId){return this.studio.db.prepare('SELECT user_id FROM studio_members WHERE room_id=? AND active=1 AND seen_at>?').all(roomId,this.media.now()-45000).map(row=>row.user_id);}
 state(roomId){
  const row=this.row(roomId),live=new Set(this.members(roomId)),enabled=new Set(this.studio.db.prepare('SELECT user_id FROM studio_room_microphones WHERE room_id=? AND enabled=1').all(roomId).map(p=>p.user_id));
  const cameras=new Set(this.studio.db.prepare('SELECT user_id FROM studio_room_cameras WHERE room_id=? AND enabled=1').all(roomId).map(p=>p.user_id));
  const presentation=this.presentation.state(roomId);return{mode:'open',microphones:Object.fromEntries([...live].map(id=>[id,{muted:!enabled.has(id)}])),cameras:Object.fromEntries([...live].map(id=>[id,{enabled:cameras.has(id)}])),presentation,requests:JSON.parse(row.requests).filter(id=>live.has(id)),revision:this.row(roomId).revision};
 }
 clear(roomId,userId){
  const row=this.studio.db.prepare('SELECT * FROM studio_room_voice WHERE room_id=?').get(roomId);if(!row)return;
  this.studio.db.prepare('DELETE FROM studio_room_microphones WHERE room_id=? AND user_id=?').run(roomId,userId);
  this.studio.db.prepare('DELETE FROM studio_room_cameras WHERE room_id=? AND user_id=?').run(roomId,userId);
  this.presentation.clear(roomId,userId);
  this.studio.db.prepare('UPDATE studio_room_voice SET requests=?,revision=revision+1 WHERE room_id=?').run(JSON.stringify(JSON.parse(row.requests).filter(id=>id!==userId)),roomId);
 }
 permission(allowed,camera=false,screen=false){return{canSubscribe:true,canPublish:allowed||camera||screen,canPublishData:true,canPublishSources:[...(allowed?['MICROPHONE']:[]),...(camera?['CAMERA']:[]),...(screen?['SCREEN_SHARE']:[])],canUpdateMetadata:false};}
 updatePermission(roomId,userId){return this.media.rpc(roomId,'UpdateParticipant',{identity:userId,permission:this.permission(this.microphoneAuthorized(roomId,userId),this.cameraAuthorized(roomId,userId),this.presentation.allowed(roomId,userId))},true);}
 cameraAuthorized(roomId,userId){return this.studio.db.prepare('SELECT authorized FROM studio_room_cameras WHERE room_id=? AND user_id=?').get(roomId,userId)?.authorized===1;}
 microphoneAuthorized(roomId,userId){return this.studio.db.prepare('SELECT authorized FROM studio_room_microphones WHERE room_id=? AND user_id=?').get(roomId,userId)?.authorized===1;}
 queue(roomId,action){const prior=this.changes.get(roomId)||Promise.resolve(),task=prior.catch(()=>{}).then(action);this.changes.set(roomId,task);task.finally(()=>{if(this.changes.get(roomId)===task)this.changes.delete(roomId);}).catch(()=>{});return task;}
 enforce(roomId,userId){return this.queue(roomId,async()=>{if(this.media.closed)return false;const state=this.state(roomId),allowed=state.microphones[userId]?.muted===false;await this.updatePermission(roomId,userId);return allowed;});}
 command(req,user,room,data){
  if(!this.media.enabled&&!['request','cancel'].includes(data?.action))throw new ApiError(503,'El servicio de voz no está configurado.');
  return this.queue(room.id,()=>this.apply(req,user,room,data));
 }
 store(roomId,userId,enabled){
  this.row(roomId);this.studio.db.prepare('INSERT INTO studio_room_microphones(room_id,user_id,enabled,authorized) VALUES(?,?,?,?) ON CONFLICT(room_id,user_id) DO UPDATE SET enabled=excluded.enabled,authorized=MAX(authorized,excluded.authorized)').run(roomId,userId,enabled?1:0,enabled?1:0);
  this.studio.db.prepare('UPDATE studio_room_voice SET revision=revision+1 WHERE room_id=?').run(roomId);
 }
 async setMicrophone(roomId,userId,enabled){
  if(!enabled)this.store(roomId,userId,false);
  try{
   // Muting is a track operation, not a revocation/republication cycle. Each
   // member already has the right to turn their own microphone back on.
   if(!enabled){const participant=await this.media.rpc(roomId,'GetParticipant',{identity:userId},true);for(const track of participant?.tracks||[])if(['MICROPHONE',2].includes(track.source)&&!track.muted)await this.media.rpc(roomId,'MutePublishedTrack',{identity:userId,track_sid:track.sid,muted:true},true);}
   await this.media.rpc(roomId,'UpdateParticipant',{identity:userId,permission:this.permission(enabled||this.microphoneAuthorized(roomId,userId),this.cameraAuthorized(roomId,userId),this.presentation.allowed(roomId,userId))},true);
  }
  catch(error){if(enabled)throw error;await this.media.rpc(roomId,'RemoveParticipant',{identity:userId},true);}
  if(enabled)this.store(roomId,userId,true);
 }
 async setCamera(roomId,userId,enabled){
  const store=()=>{this.row(roomId);this.studio.db.prepare('INSERT INTO studio_room_cameras(room_id,user_id,enabled,authorized) VALUES(?,?,?,?) ON CONFLICT(room_id,user_id) DO UPDATE SET enabled=excluded.enabled,authorized=MAX(authorized,excluded.authorized)').run(roomId,userId,enabled?1:0,enabled?1:0);this.studio.db.prepare('UPDATE studio_room_voice SET revision=revision+1 WHERE room_id=?').run(roomId);};
  if(!enabled)store();
  try{if(!enabled){const participant=await this.media.rpc(roomId,'GetParticipant',{identity:userId},true);for(const track of participant?.tracks||[])if(['CAMERA',1].includes(track.source)&&!track.muted)await this.media.rpc(roomId,'MutePublishedTrack',{identity:userId,track_sid:track.sid,muted:true},true);}await this.media.rpc(roomId,'UpdateParticipant',{identity:userId,permission:this.permission(this.microphoneAuthorized(roomId,userId),enabled||this.cameraAuthorized(roomId,userId),this.presentation.allowed(roomId,userId))},true);}
  catch(error){if(enabled)throw error;await this.media.rpc(roomId,'RemoveParticipant',{identity:userId},true);}
  if(enabled)store();
 }
 async apply(req,user,room,data){
  const current=this.studio.user(req);if(current.id!==user.id)throw new ApiError(409,'La cuenta cambió durante la solicitud.');
  const {room:active}=this.studio._room(room.id,current),state=this.state(room.id),action=data&&data.action;
  if(!['request','cancel','unmute','mute','mute-all','camera-on','camera-off','screen-on','screen-ready','screen-off','screen-place'].includes(action))throw new ApiError(400,'Acción de medios inválida.');
  if(action.startsWith('screen-')){await this.presentation.apply(current,active,data);return this.state(room.id);}
  const creator=active.host_id===user.id,target=data.participantId===undefined?user.id:data.participantId;
  if(action==='mute-all'){
   if(!creator)throw new ApiError(403,'Solo quien creó la sesión puede silenciar a los demás.');
   for(const id of this.members(room.id))if(id!==user.id)await this.setMicrophone(room.id,id,false);
  }else{
   if(typeof target!=='string'||!this.members(room.id).includes(target))throw new ApiError(400,'El participante debe estar conectado a esta sala.');
   if(target!==user.id&&(action!=='mute'||!creator))throw new ApiError(403,'Solo puedes encender tu propio micrófono; solo el creador puede silenciar a otra persona.');
   if(action==='camera-on'||action==='camera-off')await this.setCamera(room.id,user.id,action==='camera-on');
   else if(action==='request'||action==='cancel'){
    const raised=state.requests.filter(id=>id!==user.id);if(action==='request')raised.push(user.id);
    this.studio.db.prepare('UPDATE studio_room_voice SET requests=?,revision=revision+1 WHERE room_id=?').run(JSON.stringify(raised),room.id);
   }else await this.setMicrophone(room.id,target,action==='unmute');
  }
  return this.state(room.id);
 }
}
module.exports=RoomVoice;
