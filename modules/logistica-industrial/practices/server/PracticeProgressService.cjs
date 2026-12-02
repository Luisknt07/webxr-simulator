'use strict';
const {randomUUID,createHash}=require('node:crypto');
const progress=require('../schema/PracticeProgress.cjs');
const recipes=require('../configurable/Recipes.cjs');
const receivingScenarios=require('../configurable/ReceivingScenarios.cjs');
const sessionSchema=require('../schema/PracticeSession.cjs');
const {normalizeScan,HISTORY_LIMIT}=require('../schema/WarehouseScan.cjs');
const canonicalSettings=value=>sessionSchema.normalizeAttemptSettings(recipes.normalizedOptions(value));
const stableEvidence=receipt=>JSON.stringify({config:receipt.config,done:receipt.checkpoint&&receipt.checkpoint.done,baseline:receipt.checkpoint&&receipt.checkpoint.baseline,penalty:receipt.checkpoint&&receipt.checkpoint.penalty});

/** Private campaign storage. The host supplies authentication and HTTP guards. */
module.exports=class PracticeProgressService {
 constructor(host){this.host=host;this.db=host.db;this.initialized=false;}
 init(){if(this.initialized)return;this.db.exec(`
 CREATE TABLE IF NOT EXISTS logistics_practice_progress(user_id TEXT PRIMARY KEY REFERENCES studio_users(id) ON DELETE CASCADE,value TEXT NOT NULL,updated_at INTEGER NOT NULL);
 CREATE TABLE IF NOT EXISTS logistics_practice_attempts(id TEXT PRIMARY KEY,user_id TEXT NOT NULL REFERENCES studio_users(id) ON DELETE CASCADE,practice_id TEXT NOT NULL,source_sha256 TEXT NOT NULL,settings TEXT NOT NULL,created_at INTEGER NOT NULL,completed_at INTEGER,receipt TEXT,checkpoint TEXT);
 CREATE INDEX IF NOT EXISTS logistics_practice_attempt_owner ON logistics_practice_attempts(user_id,created_at);
 CREATE TABLE IF NOT EXISTS logistics_receiving_results(
   attempt_id TEXT PRIMARY KEY REFERENCES logistics_practice_attempts(id) ON DELETE CASCADE,
   user_id TEXT NOT NULL REFERENCES studio_users(id) ON DELETE CASCADE, cohort TEXT NOT NULL,
   passed INTEGER NOT NULL, seconds INTEGER NOT NULL, metres REAL NOT NULL, readers INTEGER NOT NULL, outcome TEXT NOT NULL);
 CREATE INDEX IF NOT EXISTS logistics_receiving_cohort ON logistics_receiving_results(cohort,user_id);
 CREATE TABLE IF NOT EXISTS logistics_practice_scans(
   attempt_id TEXT NOT NULL REFERENCES logistics_practice_attempts(id) ON DELETE CASCADE,
   event_id TEXT NOT NULL, scanned_at INTEGER NOT NULL, observation TEXT NOT NULL,
   PRIMARY KEY(attempt_id,event_id));
 CREATE TABLE IF NOT EXISTS logistics_demo_scans(
   scope TEXT NOT NULL, event_id TEXT NOT NULL, user_id TEXT NOT NULL REFERENCES studio_users(id) ON DELETE CASCADE,
   room_id TEXT REFERENCES studio_rooms(id) ON DELETE CASCADE, scanned_at INTEGER NOT NULL, actor TEXT NOT NULL,
   observation TEXT NOT NULL, PRIMARY KEY(scope,event_id));
 CREATE INDEX IF NOT EXISTS logistics_demo_scan_room ON logistics_demo_scans(room_id);
 `);if(!this.db.prepare('PRAGMA table_info(logistics_practice_attempts)').all().some(row=>row.name==='checkpoint'))this.db.exec('ALTER TABLE logistics_practice_attempts ADD COLUMN checkpoint TEXT');this.initialized=true;}
 fail(status,message,code='practice_invalid'){throw this.host.error(status,message,code);}
 scan(data){try{return normalizeScan(data);}catch(error){this.fail(400,error.message);}}
 journalBytes(userId){
  this.init();
  return this.db.prepare(`SELECT COALESCE(SUM(length(CAST(observation AS BLOB))+length(CAST(actor AS BLOB))),0) AS n
   FROM logistics_demo_scans WHERE scope=? OR room_id IN (SELECT id FROM studio_rooms WHERE host_id=?)`).get('user:'+userId,userId).n;
 }
 retireRoomJournal(roomId){this.init();this.db.prepare('DELETE FROM logistics_demo_scans WHERE room_id=?').run(roomId);}
 async demoScans(req,roomId,method,body,user,send){
  let event,chargedId=user.id;
  if(method==='POST'){
   this.host.limitScan(req,user.id);
   event=this.scan(await body(3072));
   const current=this.host.activeUser(req);
   if(current.id!==user.id)this.fail(409,'La cuenta activa cambió. Vuelve a abrir la tableta.');
   user=current;
  }
  if(roomId){
   const {room,member}=this.host.roomAccess(roomId,user);
   chargedId=room.host_id;
   if(event&&member.role==='observer')this.fail(403,'Los observadores solo pueden consultar las lecturas.','observer_readonly');
  }
  const scope=roomId?'room:'+roomId:'user:'+user.id;
  const unpack=row=>({...JSON.parse(row.observation),savedAt:row.scanned_at,actor:row.actor});
  if(!event){
   const rows=this.db.prepare('SELECT observation,scanned_at,actor FROM logistics_demo_scans WHERE scope=? ORDER BY rowid').all(scope);
   send(200,{scans:rows.map(unpack),previous:[]});return true;
  }
  const observation=JSON.stringify(event);
  let row;
  this.db.exec('BEGIN IMMEDIATE');
  try{
   row=this.db.prepare('SELECT observation,scanned_at,actor FROM logistics_demo_scans WHERE scope=? AND event_id=?').get(scope,event.eventId);
   if(row&&row.observation!==observation)this.fail(409,'El identificador de lectura ya corresponde a otro registro.');
   if(!row){
    row={observation,scanned_at:this.host.now(),actor:user.display_name};
    this.db.prepare('INSERT INTO logistics_demo_scans(scope,event_id,user_id,room_id,scanned_at,actor,observation) VALUES(?,?,?,?,?,?,?)').run(scope,event.eventId,user.id,roomId,row.scanned_at,row.actor,observation);
    this.db.prepare('DELETE FROM logistics_demo_scans WHERE scope=? AND rowid NOT IN (SELECT rowid FROM logistics_demo_scans WHERE scope=? ORDER BY rowid DESC LIMIT ?)').run(scope,scope,HISTORY_LIMIT);
    this.host.checkQuota(chargedId);
   }
   this.db.exec('COMMIT');
  }catch(error){this.db.exec('ROLLBACK');throw error;}
  send(200,{recorded:true,scan:unpack(row)});return true;
 }
 read(userId){const row=this.db.prepare('SELECT value FROM logistics_practice_progress WHERE user_id=?').get(userId),value=row?JSON.parse(row.value):null;return progress.normalize(value&&value.sourceSha256!==progress.SOURCE_SHA256?null:value,userId);}
 settings(data){
  const value=recipes.normalizedOptions(data);
  if(data.practiceId==='CEDI-01'&&!value.receivingDesign)value.receivingDesign=receivingScenarios.design();
  const plan=recipes.plan(data.practiceId,{...data,...value});
  if(plan.cediData)value.cediData=plan.cediData;
  return value;
 }
 receivingComparison(attempt,settings,result,userId){
  const scenario=receivingScenarios,goal=result.goal;
  const cohort=createHash('sha256').update(JSON.stringify([scenario.rules.version,attempt.source_sha256,settings.caseId,settings.mode,settings.difficulty,settings.device,settings.helps,settings.evaluation,goal,settings.cediData])).digest('hex');
  this.db.prepare('INSERT OR IGNORE INTO logistics_receiving_results(attempt_id,user_id,cohort,passed,seconds,metres,readers,outcome) VALUES(?,?,?,?,?,?,?,?)').run(attempt.id,userId,cohort,Number(result.passed),result.seconds,result.metres,result.readers,JSON.stringify(result));
  const own=this.db.prepare('SELECT outcome,attempt_id FROM logistics_receiving_results WHERE cohort=? AND user_id=? ORDER BY rowid DESC LIMIT 64').all(cohort,userId).map(row=>({...JSON.parse(row.outcome),current:row.attempt_id===attempt.id}));
  const order={service:'seconds,metres,readers',travel:'metres,seconds,readers',resources:'readers,seconds,metres'}[goal];
  const peer=this.db.prepare('SELECT seconds,metres,readers FROM logistics_receiving_results WHERE cohort=? AND user_id<>? AND passed=1 ORDER BY '+order+' LIMIT 1').get(cohort,userId);
  return {own:[...scenario.rank(own.filter(row=>row.passed),goal),...scenario.rank(own.filter(row=>!row.passed),goal)],peer:peer||null};
 }
 roomSetup(user,request){
  this.init();
  if(!request||typeof request!=='object')this.fail(400,'Selecciona una práctica.');
  let settings,practiceId;
  if(request.attemptId){
   const row=this.db.prepare('SELECT practice_id, settings FROM logistics_practice_attempts WHERE id=? AND user_id=?').get(String(request.attemptId),user.id);
   if(!row)this.fail(404,'El intento no pertenece a esta cuenta.','practice_attempt_missing');
   practiceId=row.practice_id;settings=JSON.parse(row.settings);
  }else{
   practiceId=request.practiceId;
   try{settings=this.settings({...request.settings,practiceId});}catch(error){this.fail(400,error.message);}
   const access=progress.access(this.read(user.id),practiceId);
   if(!access.routeId||settings.executionMode==='campaign'&&!access.allowed)this.fail(403,access.reason,'practice_locked');
  }
  return {version:1,practiceId,settings,sourceSha256:progress.SOURCE_SHA256};
 }
 async handle(req,res,parts,method,body,user,send){
  this.init();const route=parts.slice(1).join('/'),now=this.host.now();
  if(parts[1]==='demo-scans'&&parts.length<=3&&['GET','POST'].includes(method))return this.demoScans(req,parts[2]||null,method,body,user,send);
  if(route==='progress'&&method==='GET'){send(200,{progress:this.read(user.id),routes:progress.ROUTES,capabilities:recipes.matrix(),sourceSha256:progress.SOURCE_SHA256});return true;}
  if(route==='attempts'&&method==='POST'){
   const data=await body(32768);let settings;try{settings=this.settings(data);}catch(error){this.fail(400,error.message);}
   const access=progress.access(this.read(user.id),data.practiceId);if(!access.routeId)this.fail(400,access.reason);if(settings.executionMode==='campaign'&&!access.allowed)this.fail(403,access.reason,'practice_locked');
   const availability=recipes.availability(data.practiceId,settings.mode,settings);if(data.preview===true||!availability.ready)this.fail(400,availability.reasons.join(' ')||'Este montaje está disponible para consulta, todavía no como intento evaluado.','practice_not_verified');
   this.db.prepare('DELETE FROM logistics_practice_attempts WHERE user_id=? AND completed_at IS NULL AND created_at<?').run(user.id,now-7*86400000);
   const open=this.db.prepare('SELECT COUNT(*) AS count FROM logistics_practice_attempts WHERE user_id=? AND completed_at IS NULL').get(user.id).count;
   if(open>=64)this.db.prepare('DELETE FROM logistics_practice_attempts WHERE id IN (SELECT id FROM logistics_practice_attempts WHERE user_id=? AND completed_at IS NULL ORDER BY created_at LIMIT ?)').run(user.id,open-63);
   const attempt={id:randomUUID(),practiceId:data.practiceId,routeId:access.routeId,sourceSha256:progress.SOURCE_SHA256,settings};
   this.db.prepare('INSERT INTO logistics_practice_attempts(id,user_id,practice_id,source_sha256,settings,created_at) VALUES(?,?,?,?,?,?)').run(attempt.id,user.id,attempt.practiceId,attempt.sourceSha256,JSON.stringify(settings),now);
   send(201,{attempt,progress:this.read(user.id),capabilities:recipes.matrix()});return true;
  }
  if(route==='progress'&&method==='POST'){
   const data=await body(131072),receipt=data.receipt;
   if(!receipt||typeof receipt.attemptId!=='string')this.fail(400,'Falta el identificador de intento.');
   const attempt=this.db.prepare('SELECT * FROM logistics_practice_attempts WHERE id=? AND user_id=?').get(receipt.attemptId,user.id);
   if(!attempt)this.fail(404,'El intento no pertenece a esta cuenta.','practice_attempt_missing');
   if(attempt.practice_id!==receipt.practiceId||attempt.source_sha256!==receipt.sourceSha256)this.fail(409,'El resultado pertenece a otra práctica o edición.');
   const settings=JSON.parse(attempt.settings),config=receipt.config||{};
   for(const key of ['mode','caseId','difficulty'])if(settings[key]!==config[key])this.fail(409,'El resultado cambió las condiciones del intento.');
   try{if(JSON.stringify(sessionSchema.normalizeAttemptSettings(config.settings))!==JSON.stringify(canonicalSettings(settings)))this.fail(409,'El resultado cambió los equipos, layout, ayudas o condiciones del intento.');}catch(error){if(error.status===409||error.statusCode===409)throw error;this.fail(409,error.message);}
   const canonical=recipes.plan(attempt.practice_id,settings);
   if(config.sku!==canonical.id+'-ORDER')this.fail(400,'El SKU no corresponde a la orden de esta práctica.');
   if(config.expectedUnits!==canonical.units)this.fail(400,'El lote o documento no corresponde al intento.');
   if(!Array.isArray(config.steps)||JSON.stringify(config.steps.map(step=>[step.id,step.guard]))!==JSON.stringify(canonical.steps.map(step=>[step.id,step.guard])))this.fail(400,'Los objetivos no corresponden a esta práctica.');
   try{const expected=sessionSchema.normalizeAdapter({kind:'workflow',requirements:recipes.workflowRequirements(canonical)}),actual=sessionSchema.normalizeAdapter(config.evidenceAdapter);if(JSON.stringify(expected)!==JSON.stringify(actual))this.fail(400,'Las etapas y los actores no corresponden al proceso original.');}catch(error){this.fail(400,error.message);}
   if(attempt.completed_at&&stableEvidence(JSON.parse(attempt.receipt))!==stableEvidence(receipt))this.fail(409,'Este intento ya tiene un resultado confirmado. Inicia otro ensayo para cambiarlo.');
   let merged,verified;try{verified=progress.validateCompletion(receipt,{allowUnmetGoal:true});merged=verified.passed!==false&&settings.executionMode==='campaign'&&settings.evaluation==='assessed'?progress.mergeCompletion(this.read(user.id),receipt,{userId:user.id,now:new Date(now).toISOString()}):this.read(user.id);}catch(error){this.fail(400,error.message);}
   // SQLite serializes this synchronous merge and write; a delayed request must
   // still satisfy the currently persisted predecessor chain.
   let comparison=null;
   this.db.exec('BEGIN IMMEDIATE');try{
   this.db.prepare('INSERT INTO logistics_practice_progress(user_id,value,updated_at) VALUES(?,?,?) ON CONFLICT(user_id) DO UPDATE SET value=excluded.value,updated_at=excluded.updated_at').run(user.id,JSON.stringify(merged),now);
   this.db.prepare('UPDATE logistics_practice_attempts SET completed_at=?,receipt=? WHERE id=? AND user_id=?').run(now,JSON.stringify(receipt),attempt.id,user.id);
   this.db.prepare('DELETE FROM logistics_practice_attempts WHERE id IN (SELECT id FROM logistics_practice_attempts WHERE user_id=? AND completed_at IS NOT NULL ORDER BY completed_at DESC LIMIT -1 OFFSET 64)').run(user.id);
   if(verified.receivingResult)comparison=this.receivingComparison(attempt,settings,{...verified.receivingResult,score:verified.score,passed:verified.passed},user.id);
   this.db.exec('COMMIT');
   }catch(error){this.db.exec('ROLLBACK');throw error;}
   send(200,{progress:merged,access:progress.access(merged,receipt.practiceId),comparison});return true;
  }
  if(parts.length===4&&parts[1]==='attempts'&&parts[3]==='scans'&&['GET','POST'].includes(method)){
   const attempt=this.db.prepare('SELECT id,practice_id FROM logistics_practice_attempts WHERE id=? AND user_id=?').get(parts[2],user.id);
   if(!attempt)this.fail(404,'El intento no pertenece a esta cuenta.');
   if(method==='GET'){
    const rows=this.db.prepare('SELECT observation FROM logistics_practice_scans WHERE attempt_id=? ORDER BY rowid').all(attempt.id);
    const previous=this.db.prepare('SELECT s.observation,s.scanned_at FROM logistics_practice_scans s JOIN logistics_practice_attempts a ON a.id=s.attempt_id WHERE a.user_id=? AND a.practice_id=? AND a.id<>? ORDER BY s.scanned_at DESC,s.rowid DESC LIMIT 32').all(user.id,attempt.practice_id,attempt.id);
    send(200,{scans:rows.map(row=>JSON.parse(row.observation)),previous:previous.map(row=>({...JSON.parse(row.observation),savedAt:row.scanned_at}))});return true;
   }
   const event=this.scan(await body(3072));
   const existing=this.db.prepare('SELECT observation FROM logistics_practice_scans WHERE attempt_id=? AND event_id=?').get(attempt.id,event.eventId);
   if(existing&&existing.observation!==JSON.stringify(event))this.fail(409,'El identificador de lectura ya corresponde a otro registro.');
   if(!existing){
    this.db.prepare('INSERT INTO logistics_practice_scans(attempt_id,event_id,scanned_at,observation) VALUES(?,?,?,?)').run(attempt.id,event.eventId,now,JSON.stringify(event));
    this.db.prepare('DELETE FROM logistics_practice_scans WHERE attempt_id=? AND rowid NOT IN (SELECT rowid FROM logistics_practice_scans WHERE attempt_id=? ORDER BY rowid DESC LIMIT 128)').run(attempt.id,attempt.id);
   }
   send(200,{recorded:true});return true;
  }
  if(parts.length===4&&parts[1]==='attempts'&&parts[3]==='checkpoint'&&method==='POST'){
   const data=await body(98304),attempt=this.db.prepare('SELECT * FROM logistics_practice_attempts WHERE id=? AND user_id=?').get(parts[2],user.id);if(!attempt)this.fail(404,'El intento no pertenece a esta cuenta.');
   if(!data.checkpoint||!Array.isArray(data.checkpoint.done)||data.checkpoint.done.length>6)this.fail(400,'El registro de intento no es válido.');
   this.db.prepare('UPDATE logistics_practice_attempts SET checkpoint=? WHERE id=? AND user_id=?').run(JSON.stringify(data.checkpoint),attempt.id,user.id);send(200,{recorded:true,resumable:false,message:'Evidencias del intento guardadas. Volver a entrar inicia un ensayo nuevo; este registro no desbloquea niveles.'});return true;
  }
  this.fail(404,'Acción de campaña no disponible.','not_found');
 }
};
