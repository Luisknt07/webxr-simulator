'use strict';
const {randomUUID}=require('node:crypto'),{ApiError}=require('./validation'),schema=require('../../../packages/tools/collaboration/shared/workshop.cjs');
const mutateRoom=require('./room-mutations.cjs');
const sceneFeatures = require('../../../packages/project-model/shared/scene-features.cjs');
const demoWorkshopPanels = require('../../../packages/project-model/shared/demo-workshop-panels.cjs');
const fail=(status,message,code)=>{throw new ApiError(status,message,code);};
class RoomWorkshop{
 constructor(studio){this.studio=studio;this.db=studio.db;this.db.exec(`CREATE TABLE IF NOT EXISTS studio_room_workshops(room_id TEXT PRIMARY KEY REFERENCES studio_rooms(id) ON DELETE CASCADE,revision INTEGER NOT NULL DEFAULT 0,state TEXT NOT NULL DEFAULT '[]');CREATE TABLE IF NOT EXISTS studio_workshop_locks(room_id TEXT NOT NULL REFERENCES studio_rooms(id) ON DELETE CASCADE,item_id TEXT NOT NULL,user_id TEXT NOT NULL,token TEXT NOT NULL,expires_at INTEGER NOT NULL,lease_id TEXT,PRIMARY KEY(room_id,item_id));`);if(!this.db.prepare('PRAGMA table_info(studio_workshop_locks)').all().some(c=>c.name==='lease_id'))this.db.exec('ALTER TABLE studio_workshop_locks ADD COLUMN lease_id TEXT');if(!this.db.prepare('PRAGMA table_info(studio_room_workshops)').all().some(c=>c.name==='station_prepared'))this.db.exec('ALTER TABLE studio_room_workshops ADD COLUMN station_prepared INTEGER NOT NULL DEFAULT 0');}
 read(roomId,since){const now=this.studio.now(),row=this.db.prepare('SELECT * FROM studio_room_workshops WHERE room_id=?').get(roomId)||{revision:0,state:'[]'},moving=this.db.prepare('SELECT l.item_id AS id,l.user_id AS ownerId,l.lease_id AS leaseId FROM studio_workshop_locks l JOIN studio_members m ON m.room_id=l.room_id AND m.user_id=l.user_id WHERE l.room_id=? AND l.expires_at>? AND m.active=1 AND m.role<>? AND m.seen_at>?').all(roomId,now,'observer',now-45000).filter(v=>v.leaseId);return{revision:row.revision,stationPrepared:!!row.station_prepared,moving,sampledAt:now,...(Number(since)===row.revision?{}:{items:JSON.parse(row.state)})};}

 projectPanels(room) {
  const key = room.project_id + '/' + room.project_revision + '/' + room.room_id;
  const cache = this.surfaceCache || (this.surfaceCache = new Map());
  let panels = cache.get(key);
  if (!panels) {
   const {document} = this.studio.store.getProject(room.project_id, room.project_revision);
    const authored = demoWorkshopPanels.migrate(document);
    panels = {features:authored.studio?.environments?.find(level => level.roomId === room.room_id)?.features,
      surfaces: schema.surfaces.savedSurfaces(authored.rooms[room.room_id]),
      managed: demoWorkshopPanels.managed(authored.studio, room.room_id)};
   if (cache.size >= 16) cache.delete(cache.keys().next().value);
    cache.set(key, panels);
  }
  return panels;
 }

 projectTarget(room, id) {
  const parsed = schema.surfaces.parseId(id);
  if (!parsed || parsed.kind === 'facility') return null;
  const config = this.projectPanels(room).surfaces.get(id);
  return config ? schema.projectItem(id, config, room.host_id) : null;
 }

 saveItems(room, items, revision) {
  const state = JSON.stringify(items), size = Buffer.byteLength(state);
  if (size > 1500000) fail(413, 'El taller supera el tamaño permitido.');
  const previous = this.db.prepare('SELECT state FROM studio_room_workshops WHERE room_id=?').get(room.id);
  this.studio.access.checkQuota(room.host_id, size - Buffer.byteLength(previous?.state || '[]'));
  this.db.prepare('INSERT INTO studio_room_workshops(room_id,revision,state) VALUES(?,?,?) ON CONFLICT(room_id) DO UPDATE SET revision=excluded.revision,state=excluded.state')
    .run(room.id, revision + 1, state);
 }

 placePresentationMonitor(room, pose, relocate) {
  const id = schema.ROOM_PRESENTATION_MONITOR_ID;
  this.db.exec('BEGIN IMMEDIATE');
  try {
   const {items, moving, revision} = this.read(room.id);
   const monitor = items.find(item => item.id === id);
   if (monitor && !relocate) { this.db.exec('COMMIT'); return monitor; }
   if (moving.some(item => item.id === id)) fail(409, 'Espera a que se termine de mover el monitor.', 'workshop_locked');
   let transform;
   try { transform = schema.pose(pose); } catch (error) { fail(400, error.message); }
   let placed = monitor;
   if (placed) Object.assign(placed, transform, {revision: placed.revision + 1});
   else {
    const count = items.filter(item => item.kind === 'browser' && !schema.surfaces.parseId(item.id)).length;
    if (schema.objectCount(items) >= schema.MAX_ITEMS || count >= schema.KIND_LIMITS.browser) fail(409, 'Libera una pantalla del taller antes de colocar el monitor.');
    placed = {...schema.item({kind:'browser', label:'Monitor móvil de la sala', url:'smarttwin://presentation', ...transform}),
     id, ownerId:room.host_id, revision:1, showAddress:false};
    items.push(placed);
   }
   this.saveItems(room, items, revision);
   this.db.exec('COMMIT');
   return placed;
  } catch (error) { this.db.exec('ROLLBACK'); throw error; }
 }

 apply(user,room,member,data){if(member.role==='observer'&&(!data||data.action!=='release'))fail(403,'El observador puede consultar las herramientas.');if(!data||!['create','transform','delete','edit-note','edit-measure','clear-board','ink-history','lock','release','prepare-station','navigate','playback'].includes(data.action))fail(400,'Acción de taller no válida.');
  const transient=data.action==='lock'||data.action==='release';
  // History belongs to the authenticated participant. The client never
  // supplies restored packets. Idempotent retries must not advance it twice.
  const histories=this.histories??=new Map(),key=JSON.stringify([room.id,user.id]);
  const pending={history:histories.get(key)||new schema.InkHistory(60)};
  const receipt=mutateRoom(this.studio,room,user,transient?undefined:'workshop',data,()=>this._change(user,room,data,transient,pending));
  if(pending.commit){
   pending.commit();
   histories.delete(key);histories.set(key,pending.history);
   if(histories.size>32)histories.delete(histories.keys().next().value);
  }
  return {...this.read(room.id),...receipt};
 }
 _change(user,room,data,transient,pending){
  const current=this.read(room.id), previous=current.items||[];
  const managesStation = (data.action === 'prepare-station' || previous.some(item => item.stationSlot)) && this.projectPanels(room).managed;
  let items = managesStation ? demoWorkshopPanels.sessionItems(previous) : previous;
  const history=data.action==='ink-history';
  const before=items.slice();
  const targetIndex=items.findIndex(v=>v.id===data.id),now=this.studio.now();let target=items[targetIndex],result={};
  if(schema.surfaces.parseId(data.id)) {
   if(!['navigate','clear-board','playback'].includes(data.action))fail(403,'Edita el panel en el editor del escenario.');
   const surface=this.projectTarget(room,data.id);
   if(!surface)fail(404,'El panel no pertenece a este escenario.');
   if(!target||target.startUrl!==surface.startUrl)target=surface;
  }
  const feature = schema.toolFeature(history?'stroke':data.action === 'create' ? data.item?.kind : target?.kind);
  let enabled;
  if ((feature && data.action !== 'release') || data.action === 'prepare-station') {
   enabled = sceneFeatures.resolve(this.studio.administration?.featurePolicy?.(),this.projectPanels(room).features);
   if (feature && !enabled[feature]) fail(403,'Esta herramienta está desactivada en el escenario.');
  }
  const presentation=this.studio.media?.voice.presentation;
  if (target?.kind === 'browser' && ['delete','navigate'].includes(data.action) && presentation?.usesMonitor(room.id,target.id)) {
   fail(409,'Detén la presentación antes de quitar el monitor o cambiar su dirección.','presentation_in_use');
  }
  if ((data.action === 'clear-board' && target?.allowDrawing === false) ||
      (['delete','edit-note'].includes(data.action) && target?.boardId && this.projectTarget(room, target.boardId)?.allowDrawing === false)) {
   fail(403, 'La pizarra es de consulta.');
  }
  this.db.prepare('DELETE FROM studio_workshop_locks WHERE expires_at<=? OR room_id=? AND user_id IN (SELECT user_id FROM studio_members WHERE room_id=? AND (active=0 OR seen_at<? OR role=?))').run(now,room.id,room.id,now-45000,'observer');
  const lock=target&&this.db.prepare('SELECT * FROM studio_workshop_locks WHERE room_id=? AND item_id=?').get(room.id,target.id);
  const looseCount=kind=>items.filter(value=>value.kind===kind&&!schema.surfaces.parseId(value.id)).length;
  if(data.action==='prepare-station'){if(user.id!==room.host_id)fail(403,'El creador prepara el espacio compartido.');if(managesStation)return {};let defaults;try{defaults=schema.stationItems(data.pose);}catch(e){fail(400,e.message);}const missing=defaults.filter(value=>(value.kind!=='board'||enabled.sketch)&&!items.some(item=>item.stationSlot===value.stationSlot));if(!missing.length&&current.stationPrepared)return {};for(const value of missing){if(schema.objectCount(items)>=schema.MAX_ITEMS||looseCount(value.kind)>=schema.KIND_LIMITS[value.kind])fail(409,'Libera una pizarra o pantalla antes de preparar el espacio.');items.push({...value,id:randomUUID(),ownerId:user.id,revision:1});}result.stationPrepared=true;
  }else if(history){
   if(typeof data.redo!=='boolean'||(data.boardId!==undefined&&typeof data.boardId!=='string'))fail(400,'Historial no válido.');
   if(data.boardId){
    const board=this.projectTarget(room,data.boardId)||items.find(s=>s.id===data.boardId);
    if(board?.kind!=='board'||board.allowDrawing===false)fail(403,'La pizarra no admite cambios.');
   }
   let step;
   try{step=pending.history.plan(items,data.boardId?'board:'+data.boardId:data.surface?'surface':'air',data.redo,user.id);}
   catch(error){fail(409,error.message);}
   if(!step)return {};
   for(const {s} of [...step.drop,...step.put]){
    if(s.ownerId!==user.id&&room.host_id!==user.id)fail(403,'Solo puedes recuperar tus propios trazos.');
    if(current.moving.some(move=>move.id===s.id))fail(409,'Termina el movimiento antes de editar.');
   }
   items=step.items;pending.commit=step.commit;
  }else if(data.action==='create'){
   if(data.item?.kind!=='stroke'&&schema.objectCount(items)>=schema.MAX_ITEMS)fail(409,'La sala alcanzó el límite de elementos del taller.');
   let value;try{value=schema.item(data.item);}catch(e){fail(400,e.message);}
   if(value.layers||value.layerId||value.mask)fail(400,'Edita las capas en el taller individual.');
   if(schema.KIND_LIMITS[value.kind]&&looseCount(value.kind)>=schema.KIND_LIMITS[value.kind])fail(409,'La sala alcanzó el límite de pantallas o medidas para mantener un rendimiento estable.');
   if(value.boardId){
    const board=this.projectTarget(room,value.boardId)||items.find(item=>item.id===value.boardId&&item.kind==='board');
    if(!board)fail(400,'La pizarra ya no está disponible.');
    if(board.allowDrawing===false)fail(403,'La pizarra es de consulta.');
   }
   if(data.continuation === true && !items.some(part => schema.sameBoardStroke(part,value,user.id))) {
     fail(409,'El trazo se borró mientras se dibujaba.','workshop_stroke_removed');
   }
   const added={...value,id:randomUUID(),ownerId:user.id,revision:1};items.push(added);result.id=added.id;
  }else{if(!target)fail(404,'El elemento ya no está disponible.');if(lock&&lock.user_id!==user.id)fail(409,'Otra persona está moviendo este elemento.','workshop_locked');
   if(data.action==='lock'){if(data.token!==undefined&&(!lock||lock.token!==data.token))fail(409,'La reserva anterior ya no está activa.','workshop_lock_expired');const token=data.token||randomUUID(),leaseId=data.token&&lock.lease_id||randomUUID();this.db.prepare('INSERT INTO studio_workshop_locks(room_id,item_id,user_id,token,expires_at,lease_id) VALUES(?,?,?,?,?,?) ON CONFLICT(room_id,item_id) DO UPDATE SET user_id=excluded.user_id,token=excluded.token,expires_at=excluded.expires_at,lease_id=excluded.lease_id').run(room.id,target.id,user.id,token,now+6000,leaseId);result={token,leaseId};}
   if(data.action==='release'){if(lock){if(data.token!==lock.token)fail(409,'La reserva anterior ya terminó.','workshop_lock_expired');this.db.prepare('DELETE FROM studio_workshop_locks WHERE room_id=? AND item_id=? AND token=?').run(room.id,target.id,data.token);}}

   if(data.action==='edit-measure'){
    if(user.id!==target.ownerId)fail(403,'Solo el autor puede modificar los puntos de esta medida.');
    if(target.revision!==data.expectedRevision)fail(409,'La medida cambió. Vuelve a seleccionar el punto.','workshop_conflict');
    try{items[targetIndex]=schema.editMeasure(target,data);}catch(error){fail(400,error.message);}
   }
   if(data.action==='edit-note'){
    if(user.id!==target.ownerId && user.id!==room.host_id)fail(403,'Solo el autor o el creador puede editar esta nota.');
    if(target.revision!==data.expectedRevision)fail(409,'La nota cambió. Vuelve a seleccionarla.','workshop_conflict');
    const board=this.projectTarget(room,target.boardId)||items.find(item=>item.id===target.boardId&&item.kind==='board');
    if(!board||board.allowDrawing===false)fail(403,'La pizarra no admite cambios.');
    try{items[targetIndex]=schema.sketch.editNote(target,data,schema.item);}catch(error){fail(400,error.message);}
   }
   if(data.action==='transform'){
    if(!lock||lock.token!==data.token)fail(409,'Reserva el elemento antes de moverlo.','workshop_lock_required');
    if(target.revision!==data.expectedRevision)fail(409,'El elemento cambió; vuelve a seleccionarlo.','workshop_conflict');
    let transform;try{transform=schema.pose(data.pose);}catch(e){fail(400,e.message);}
    Object.assign(target,transform,{revision:target.revision+1});
    this.db.prepare('UPDATE studio_workshop_locks SET expires_at=? WHERE room_id=? AND item_id=?').run(now+6000,room.id,target.id);
    if(target.kind==='browser')presentation?.moveMonitor(room.id,target);
   }
   if(data.action==='navigate'){
    if(target.kind!=='browser')fail(400,'Selecciona un monitor web.');
    if(target.id===schema.ROOM_PRESENTATION_MONITOR_ID)fail(403,'Usa este monitor para la pantalla compartida.');
    if(target.revision!==data.expectedRevision)fail(409,'La dirección cambió; vuelve a intentarlo.','workshop_conflict');
    if(targetIndex<0&&schema.objectCount(items)>=schema.MAX_ITEMS)fail(409,'Libera un elemento antes de guardar otra dirección.');
    let next;try{next=schema.projectNavigation(target,data.url);}catch(e){fail(400,e.message);}
    if(targetIndex<0)items.push(next);else items[targetIndex]=next;
   }
   if(data.action==='playback'){
    if(target.kind!=='browser'||target.type!=='video')fail(400,'Selecciona un video directo.');
    if(user.id!==room.host_id&&user.id!==target.ownerId)fail(403,'El creador o el autor del monitor controla el video compartido.');
    if(target.url!==data.url||target.revision!==data.expectedRevision)fail(409,'El video cambió. Vuelve a intentarlo.','workshop_conflict');
    if(targetIndex<0&&schema.objectCount(items)>=schema.MAX_ITEMS)fail(409,'La sala alcanzó el límite de elementos del taller.');
    let playback;try{playback=schema.videoPlayback(data,now);}catch(error){fail(400,error.message);}
    const next={...target,playback,revision:target.revision+1};
    if(targetIndex<0)items.push(next);else items[targetIndex]=next;
   }
   if(['delete','clear-board'].includes(data.action)){
    if(user.id!==target.ownerId&&user.id!==room.host_id)fail(403,'Solo el autor o el creador puede borrar este elemento.');
    if(target.kind==='measure'&&data.expectedRevision!==undefined&&data.expectedRevision!==target.revision)fail(409,'La medida cambió.','workshop_conflict');
    if(data.action==='clear-board'&&target.kind!=='board')fail(400,'Selecciona una pizarra.');
    const removeLock=this.db.prepare('DELETE FROM studio_workshop_locks WHERE room_id=? AND item_id=?');
    for(let i=items.length-1;i>=0;i--){
     const item=items[i];
     if(item.boardId!==target.id && !(data.action==='delete' && (item.id===target.id || schema.sameBoardStroke(item,target)))) continue;
     removeLock.run(room.id,item.id);
     items.splice(i,1);
    }
    if(data.action==='delete'&&target.kind==='browser')presentation?.removeMonitor(room.id,target.id);
   }
  }
  // A lease heartbeat only changes the moving list. Keep item revisions
  // stable so other clients can keep polling without downloading all strokes.
  if(transient)return result;
  this.saveItems(room, items, current.revision);
  if(!history&&(data.action==='clear-board'||target?.kind==='stroke'||data.item?.kind==='stroke')){
   pending.commit=()=>pending.history.record(data.action,data,before,items);
  }
  if(result.stationPrepared)this.db.prepare('UPDATE studio_room_workshops SET station_prepared=1 WHERE room_id=?').run(room.id);
  return result;
 }
}
module.exports=RoomWorkshop;
