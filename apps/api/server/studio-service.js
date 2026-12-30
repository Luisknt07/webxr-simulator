'use strict';

const {randomBytes, randomUUID, createHash} = require('node:crypto');
const {encodePassword, verifyPassword} = require('./passwords.cjs');
const {ApiError, plain, safeTree} = require('./validation');
const mutateRoom=require('./room-mutations.cjs');
const {ProjectAccess} = require('./project-access');
const {createPracticeService}=require('./practice-service.cjs');
const {normalizeAppearance,defaultHumanBase}=require('../../../packages/tools/collaboration/shared/avatar-appearance.cjs');
const {groupRooms,validTour}=require('../../../packages/museography/catalog.mjs');
const panoramaTour=require('../../../packages/project-model/shared/panorama-tour.cjs');
const {normalizeCabPose}=require('../../../packages/tools/collaboration/shared/cab-pose.cjs');

const COOKIE = 'hello_studio_session';
const SESSION_MS = 7 * 24 * 60 * 60 * 1000;
const PRESENCE_MS = 45000;
const LOCK_MS = 6000;
const MAX_STATE_BYTES = 4 * 1024 * 1024;
const EVENT_BATCH = 1000;
const CHAT_TTL = 120000;
const CHAT_LIMIT = 40;
const IDENTIFIER = /^[a-zA-Z0-9][a-zA-Z0-9_.:-]{0,199}$/;
const COLORS = /^#[a-fA-F0-9]{6}$/;
const AVATAR_BASES = ['identity','human-f07','human-m04','human-f04','human-m06','capsule','robot','explorer'];
const DEFAULT_AVATAR = {version: 1, base: 'identity', bodyColor: '#5cead5', accentColor: '#26364b', skinColor: '#d4a77e',bodyMode:'upper',configured:false};

function fail(status, message, code) { throw new ApiError(status, message, code); }
function text(value, minimum = 1, maximum = 120) {
  if (typeof value !== 'string' || value.trim().length < minimum || value.length > maximum || /[\u0000-\u001f]/.test(value)) {
    fail(400, 'El texto no tiene una longitud o formato válido.');
  }
  return value.trim();
}
function id(value) {
  if (typeof value !== 'string' || !IDENTIFIER.test(value)) fail(400, 'Identificador inválido.');
  return value;
}
function integer(value, minimum = 0, maximum = Number.MAX_SAFE_INTEGER) {
  if (!Number.isSafeInteger(value) || value < minimum || value > maximum) fail(400, 'El número no es válido.');
  return value;
}
function object(value, limit = MAX_STATE_BYTES) {
  if (!plain(value)) fail(400, 'Se esperaba un objeto JSON.');
  safeTree(value);
  const encoded = JSON.stringify(value);
  if (Buffer.byteLength(encoded) > limit) fail(413, 'El estado supera el límite permitido.', 'payload_too_large');
  return encoded;
}
function avatar(value) {
  if (!plain(value) || value.version !== 1 || !AVATAR_BASES.includes(value.base)) fail(400, 'El avatar no es compatible.');
  const result = {version: 1, base: value.base};
  ['bodyColor', 'accentColor', 'skinColor'].forEach(key => {
    if (typeof value[key] !== 'string' || !COLORS.test(value[key])) fail(400, 'El color del avatar no es válido.');
    result[key] = value[key].toLowerCase();
  });
  if(value.representation!==undefined){if(!['avatar','camera'].includes(value.representation))fail(400,'La representación no es compatible.');result.representation=value.representation;}
  if(value.bodyMode!==undefined){if(!['tracked','upper','complete'].includes(value.bodyMode))fail(400,'El modo corporal no es compatible.');result.bodyMode=value.bodyMode;}
  if(value.configured!==undefined){if(typeof value.configured!=='boolean'||value.configured&&!/^human-(?:f07|m04|f04|m06)$/.test(value.base))fail(400,'Selecciona una apariencia humana antes de continuar.');result.configured=value.configured;}
  if(value.presentation!==undefined){if(!defaultHumanBase(value.presentation))fail(400,'La apariencia base del avatar no es compatible.');result.presentation=value.presentation;}
  if(value.appearance!==undefined){try{result.appearance=normalizeAppearance(value.appearance);}catch(error){fail(400,error.message);}}
  return result;
}
function preferences(value) {
  if (!plain(value)) fail(400, 'Preferencias inválidas.');
  if (!['left', 'right'].includes(value.handedness) || !['teleport', 'smooth'].includes(value.locomotion)) {
    fail(400, 'Selecciona una mano y un modo de desplazamiento compatibles.');
  }
  return {handedness: value.handedness, locomotion: value.locomotion};
}
function pose(value) {
  if (!plain(value)) fail(400, 'Pose inválida.');
  const vector = (v, length) => {
    if (!Array.isArray(v) || v.length !== length || v.some(n => !Number.isFinite(n) || Math.abs(n) > 10000)) fail(400, 'Pose inválida.');
    return v.slice();
  };
  const result = {position: vector(value.position, 3), quaternion: vector(value.quaternion, 4)};
  const magnitude = Math.hypot.apply(null, result.quaternion);
  if (magnitude < 0.99 || magnitude > 1.01) fail(400, 'Orientación inválida.');
  if (value.left) result.left = pose(value.left);
  if (value.right) result.right = pose(value.right);
  if(['desktop','vr'].includes(value.mode))result.mode=value.mode;
  if(['walk','fly','seated'].includes(value.locomotion))result.locomotion=value.locomotion;
  if(typeof value.seated==='boolean')result.seated=value.seated;
  if(value.cab!==undefined){
    const cab=result.seated===true&&normalizeCabPose(value.cab,result.position);
    if(!cab)fail(400,'Postura de cabina inválida.');
    result.cab=cab;
  }
  if(typeof value.active==='boolean')result.active=value.active;
  return result;
}
function hash(value) { return createHash('sha256').update(value).digest('hex'); }
function cookieToken(req) {
  const cookies = (req.headers.cookie || '').split(';');
  const matches = cookies.map(part => part.trim()).filter(part => part.startsWith(COOKIE + '='));
  if (matches.length !== 1) return null;
  const token = matches[0].slice(COOKIE.length + 1);
  return /^[a-f0-9]{64}$/.test(token) ? token : null;
}

// The project database remains the only durable store. All tables are additive;
// existing projects, revisions and binary files are left in their original place.
class StudioService {
  constructor(options) {
    if (!options || !options.store || !options.store.db) throw new Error('Studio necesita el almacén del proyecto.');
    this.store = options.store;
    this.db = options.store.db;
    this.json = options.json;
    this.readBody = options.readBody;
    this.verifyWrite = options.verifyWrite;
    this.now = options.now || Date.now;
    this.allowBootstrapRegistration = options.allowBootstrapRegistration === true;
    this.requireSecureCookies = options.requireSecureCookies !== false;
    this.roomLimit=options.roomLimit||10;
    const ids = options.publicSceneIds ?? (options.publicSceneId === null ? null : [options.publicSceneId ?? 'vr-robot-dispatch']);
    if (ids !== null && (!Array.isArray(ids) || !ids.length || ids.length > 2 || new Set(ids).size !== ids.length ||
      ids.some(id => typeof id !== 'string' || !/^[a-z0-9-]{1,80}$/.test(id)))) throw new Error('El perfil público no es válido.');
    this.publicSceneIds = ids && Object.freeze([...ids]);
    this.publicSceneId = ids?.[0] ?? null;
    this.exampleCatalogPath = options.exampleCatalogPath;
    this.projectionsDir = options.projectionsDir;
    this.frameworkModulesRoot = options.frameworkModulesRoot || process.env.SMARTTWIN_MODULES_ROOT;
    this.rate = new Map();
    this.roomChats = new Map();
    this.chatOrder = 0;
    this.practices=createPracticeService(this);
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS studio_users (
        id TEXT PRIMARY KEY, username TEXT NOT NULL UNIQUE, salt TEXT NOT NULL, password_hash TEXT NOT NULL,
        display_name TEXT NOT NULL, avatar TEXT NOT NULL, image TEXT, preferences TEXT NOT NULL,
        role TEXT NOT NULL CHECK(role IN ('creator','viewer')), created_at INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS studio_sessions (
        token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES studio_users(id) ON DELETE CASCADE,
        expires_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS studio_sessions_expiry ON studio_sessions(expires_at);
      CREATE TABLE IF NOT EXISTS studio_settings (key TEXT PRIMARY KEY,value TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS studio_progress (
        user_id TEXT NOT NULL REFERENCES studio_users(id) ON DELETE CASCADE, project_id TEXT NOT NULL REFERENCES projects(id),
        mission_id TEXT NOT NULL, mission_version INTEGER NOT NULL, value TEXT NOT NULL, updated_at INTEGER NOT NULL,
        PRIMARY KEY(user_id, project_id, mission_id)
      );
      CREATE TABLE IF NOT EXISTS studio_checkpoints (
        id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES studio_users(id) ON DELETE CASCADE,
        project_id TEXT NOT NULL REFERENCES projects(id), project_revision INTEGER NOT NULL,
        version INTEGER NOT NULL, name TEXT NOT NULL, room_id TEXT NOT NULL, state TEXT NOT NULL,
        created_at INTEGER NOT NULL, FOREIGN KEY(project_id,project_revision) REFERENCES revisions(project_id,revision)
      );
      CREATE INDEX IF NOT EXISTS studio_checkpoints_user ON studio_checkpoints(user_id,created_at DESC);
      CREATE TABLE IF NOT EXISTS studio_rooms (
        id TEXT PRIMARY KEY, code TEXT NOT NULL UNIQUE, host_id TEXT NOT NULL REFERENCES studio_users(id),
        project_id TEXT NOT NULL REFERENCES projects(id), project_revision INTEGER NOT NULL,
        room_id TEXT NOT NULL, name TEXT NOT NULL, state TEXT NOT NULL, revision INTEGER NOT NULL DEFAULT 0,
        state_sequence INTEGER NOT NULL DEFAULT 0,
        next_sequence INTEGER NOT NULL DEFAULT 1, closed INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL,
        FOREIGN KEY(project_id,project_revision) REFERENCES revisions(project_id,revision)
      );
      CREATE TABLE IF NOT EXISTS studio_members (
        room_id TEXT NOT NULL REFERENCES studio_rooms(id), user_id TEXT NOT NULL REFERENCES studio_users(id),
        role TEXT NOT NULL CHECK(role IN ('host','participant','observer')), active INTEGER NOT NULL DEFAULT 1,
        pose TEXT, seen_at INTEGER NOT NULL, PRIMARY KEY(room_id,user_id)
      );
      CREATE TABLE IF NOT EXISTS studio_room_events (
        room_id TEXT NOT NULL REFERENCES studio_rooms(id), sequence INTEGER NOT NULL, user_id TEXT NOT NULL,
        type TEXT NOT NULL, payload TEXT NOT NULL, created_at INTEGER NOT NULL,
        PRIMARY KEY(room_id,sequence)
      );
      CREATE TABLE IF NOT EXISTS studio_room_receipts (
        room_id TEXT NOT NULL REFERENCES studio_rooms(id) ON DELETE CASCADE, user_id TEXT NOT NULL,
        operation_id TEXT NOT NULL, digest TEXT NOT NULL, result TEXT NOT NULL, bytes INTEGER NOT NULL,
        PRIMARY KEY(room_id,user_id,operation_id)
      ) WITHOUT ROWID;
      CREATE TABLE IF NOT EXISTS studio_locks (
        room_id TEXT NOT NULL REFERENCES studio_rooms(id), object_id TEXT NOT NULL,
        user_id TEXT NOT NULL REFERENCES studio_users(id), expires_at INTEGER NOT NULL,
        PRIMARY KEY(room_id,object_id)
      );
    `);
    this.meetings=require('./meeting-plan.cjs').createMeetingPlan(this.db,this.roomLimit,options.roomLimit||60);
    // Additive migration for installations created by the first Studio build.
    // Row insertion order identifies its original local account unambiguously.
    if (!this.db.prepare("SELECT value FROM studio_settings WHERE key='owner'").get()) {
      const first = this.db.prepare('SELECT id FROM studio_users ORDER BY rowid LIMIT 1').get();
      if (first) this.db.prepare("INSERT OR IGNORE INTO studio_settings VALUES('owner',?)").run(first.id);
    }
    const RoomWorkshop=require('./room-workshop.cjs');this.workshop=new RoomWorkshop(this);
    const {InstallationModules} = require('./installation-modules.cjs');
    this.modules = new InstallationModules(this);
    this.access = new ProjectAccess(this);
    const administrationPath = require('node:path').join(__dirname, 'studio-administration.js');
    if (require('node:fs').existsSync(administrationPath)) {
      const {StudioAdministration} = require(administrationPath); this.administration = new StudioAdministration(this);
    }
    const {FrameworkProjects} = require('./framework-projects.cjs'); this.frameworkProjects = new FrameworkProjects(this);
    this.modules.migrate();
  }

  _owner(userId) {
    const setting = this.db.prepare("SELECT value FROM studio_settings WHERE key='owner'").get();
    return !!setting && setting.value === userId;
  }

  _profile(row) {
    return {id: row.id, username: row.username, displayName: row.display_name, avatar: JSON.parse(row.avatar),
      profileImage: row.image, preferences: JSON.parse(row.preferences), role: row.role, superadmin: this._owner(row.id),
      quota: this.access && this.access.usage(row.id),
      permissions: {editor: row.role === 'creator', createProject: row.role === 'creator', manageUsers: this._owner(row.id)}};
  }

  user(req, required = true) {
    const token = cookieToken(req);
    const row = token && this.db.prepare(`SELECT u.* FROM studio_sessions s JOIN studio_users u ON u.id=s.user_id
      WHERE s.token_hash=? AND s.expires_at>?`).get(hash(token), this.now());
    if (!row && required) fail(401, 'Inicia sesión para continuar.', 'authentication_required');
    if (row && this.access) this.access.touch(row.id);
    return row || null;
  }

  requireEditor(req) {
    const user = this.user(req);
    this._expectedUser(req, user);
    if (user.role !== 'creator') fail(403, 'Tu cuenta no tiene permiso para editar.', 'editor_forbidden');
    return user;
  }

  _expectedUser(req, user) {
    const expected = req.headers['x-studio-user'];
    if (expected !== undefined && (!user || expected !== user.id)) {
      fail(409, 'La cuenta cambió en otra ventana. Recarga Studio antes de continuar.', 'session_changed');
    }
  }

  _limit(req, key, maximum, span) {
    const address = req.studioClientAddress || req.socket && req.socket.remoteAddress || 'local';
    const rateKey = key + ':' + address;
    const now = this.now();
    let item = this.rate.get(rateKey);
    if (!item || now >= item.until) item = {count: 0, until: now + span};
    if (++item.count > maximum) fail(429, 'Demasiados intentos. Vuelve a intentarlo más tarde.', 'rate_limited');
    this.rate.set(rateKey, item);
    if (this.rate.size > 4096) for (const [key, entry] of this.rate) if (entry.until < now) this.rate.delete(key);
  }

  _cookie(req, res, token, maxAge = SESSION_MS / 1000) {
    // Only the standalone server may mark a verified TLS reverse-proxy hop.
    // Forwarded headers from arbitrary requests never decide cookie security.
    const secure = !!(req.socket && req.socket.encrypted) || req.studioSecure === true;
    if (this.requireSecureCookies && !secure) fail(426, 'La sesión requiere HTTPS.', 'https_required');
    res.setHeader('Set-Cookie', COOKIE + '=' + token + '; Path=/; HttpOnly; SameSite=Strict; Max-Age=' + maxAge + (secure ? '; Secure' : ''));
  }

  _session(req, res, user) {
    if (this.requireSecureCookies && !(req.socket && req.socket.encrypted) && req.studioSecure !== true) fail(426, 'La sesión requiere HTTPS.', 'https_required');
    this.db.prepare('DELETE FROM studio_sessions WHERE expires_at<=?').run(this.now());
    // Rotate this browser's previous session, including on account switches.
    const previous = cookieToken(req);
    if (previous) this.db.prepare('DELETE FROM studio_sessions WHERE token_hash=?').run(hash(previous));
    const token = randomBytes(32).toString('hex');
    this.db.prepare('INSERT INTO studio_sessions VALUES(?,?,?)').run(hash(token), user.id, this.now() + SESSION_MS);
    this._cookie(req, res, token);
    return this._profile(user);
  }

  async bootstrapOwner(data) {
    // Local-only API for the CLI. This method is never routed over HTTP.
    if (this.db.prepare("SELECT value FROM studio_settings WHERE key='owner'").get()) fail(409, 'El administrador ya está configurado.', 'owner_already_configured');
    const username = text(data.username, 3, 48).toLowerCase();
    if (!/^[a-z0-9][a-z0-9_.-]{2,47}$/.test(username)) fail(400, 'El nombre de administrador no es válido.');
    if (typeof data.password !== 'string' || data.password.length < 12 || data.password.length > 256) fail(400, 'Usa una contraseña de entre 12 y 256 caracteres.');
    const displayName = text(data.displayName || username, 1, 80), userId = randomUUID();
    const {salt, passwordHash} = await encodePassword(data.password);
    this.db.exec('BEGIN IMMEDIATE');
    try {
      if (this.db.prepare("SELECT value FROM studio_settings WHERE key='owner'").get()) fail(409, 'El administrador ya está configurado.', 'owner_already_configured');
      this.db.prepare('INSERT INTO studio_users(id,username,salt,password_hash,display_name,avatar,image,preferences,role,created_at) VALUES(?,?,?,?,?,?,?,?,?,?)').run(userId, username, salt, passwordHash, displayName, JSON.stringify(DEFAULT_AVATAR), null, JSON.stringify({handedness:'right',locomotion:'smooth'}), 'creator', this.now());
      this.db.prepare("INSERT INTO studio_settings VALUES('owner',?)").run(userId);
      this.db.prepare("INSERT OR IGNORE INTO studio_settings VALUES('registration_invitation_only',?)").run(data.invitationOnly === false ? 'false' : 'true');
      this.access.ensureUser(userId); this.db.exec('COMMIT');
      return {id:userId, username, configured:true};
    } catch (error) {this.db.exec('ROLLBACK'); throw error;}
  }

  _project(projectId, revision, user) {
    if (user) this.access.require(user, projectId);
    const project = this.store.getProject(id(projectId), integer(revision, 1));
    return project;
  }

  _museumState(payload) {
    if(payload.museum===undefined)return;
    const allowed=groupRooms(this.administration?.library.views()?.turismo,
      this.administration?.featurePolicy()?.tour360!==false).map(room=>room.id);
    if(payload.lobby!=='turismo'||!allowed.includes('lobby')||!validTour(payload.museum,allowed))
      fail(400,'La sala del museo no está disponible.','museum_room_invalid');
    payload.museum={id:payload.museum.id,era:payload.museum.era};
  }
  _compatible(projectId, revision) {
    const latest = this.store.getProject(projectId);
    if (latest.revision !== revision) fail(409, 'El proyecto cambió desde este guardado. Abre su revisión original para reanudarlo.', 'checkpoint_incompatible');
  }

  _checkpoint(row, includeState = false) {
    const result = {id: row.id, version: row.version, projectId: row.project_id, projectRevision: row.project_revision,
      name: row.name, roomId: row.room_id, createdAt: new Date(row.created_at).toISOString()};
    const project = this.db.prepare('SELECT revision FROM projects WHERE id=?').get(row.project_id);
    result.compatible = !!project && project.revision === row.project_revision;
    if (includeState) result.state = JSON.parse(row.state);
    return result;
  }

  _room(roomId, user, touch = true) {
    const room = this.db.prepare('SELECT * FROM studio_rooms WHERE id=? AND closed=0').get(id(roomId));
    if (!room) fail(404, 'La sala no está disponible.', 'room_not_found');
    this.access.require(user, room.project_id);
    const member = this.db.prepare('SELECT * FROM studio_members WHERE room_id=? AND user_id=? AND active=1').get(room.id, user.id);
    if (!member) fail(403, 'Debes unirte a esta sala.', 'room_forbidden');
    if (touch) {
      // A suspended browser can wake after another member has taken its slot.
      const since = this.now() - PRESENCE_MS;
      if (member.seen_at <= since) {
        const count=this.db.prepare('SELECT COUNT(*) AS n FROM studio_members WHERE room_id=? AND active=1 AND seen_at>?').get(room.id,since).n;
        const capacity=this.meetings.limit(room,this.roomLimit);
        if(count>=capacity)fail(409, 'La sala está llena. Esperando una plaza para reconectar.', 'room_full');
        if(count>=50 && capacity>50 && member.role==='participant'){
          member.role='observer';
          this.db.prepare("UPDATE studio_members SET role='observer' WHERE room_id=? AND user_id=?").run(room.id,user.id);
        }
      }
      this.db.prepare('UPDATE studio_members SET seen_at=? WHERE room_id=? AND user_id=?').run(this.now(), room.id, user.id);
    }
    return {room, member};
  }

  close() {
    clearInterval(this.chatCleanup);
    this.roomChats.clear();
    this.media?.close();
  }

  // Chat never enters a project, checkpoint or the action journal. Only the
  // active audience at send time can catch up after a temporary network gap.
  _forgetChat(roomId, userId) {
    const rows = this.roomChats.get(roomId);
    if (!rows) return;
    for (const row of rows) row.audience.delete(userId);
    if (rows.every(row => !row.audience.size)) this.roomChats.delete(roomId);
  }

  _chatRows(roomId) {
    const rows = this.roomChats.get(roomId);
    if (!rows) return [];
    const cutoff = this.now() - CHAT_TTL;
    while (rows.length && rows[0].message.at <= cutoff) rows.shift();
    if (!rows.length) this.roomChats.delete(roomId);
    return rows;
  }

  _sendChat(roomId, user, data) {
    const value = text(data.text, 1, 400), nonce = id(data.nonce);
    const rows = this._chatRows(roomId);
    const prior = rows.find(row => row.nonce === nonce && row.message.id === user.id && row.audience.has(user.id));
    if (prior) {
      if (prior.message.text !== value) fail(409, 'Este envío ya tiene otro mensaje.', 'chat_conflict');
      return prior.message;
    }
    const at = this.now();
    const audience = new Set(this.db.prepare('SELECT user_id FROM studio_members WHERE room_id=? AND active=1 AND seen_at>?').all(roomId, at - PRESENCE_MS).map(row => row.user_id));
    const message = {mid: randomUUID(), order: ++this.chatOrder, id: user.id, name: user.display_name, text: value, at};
    rows.push({nonce, audience, message});
    if (rows.length > CHAT_LIMIT) rows.shift();
    this.roomChats.delete(roomId);
    this.roomChats.set(roomId, rows);
    if (this.roomChats.size > 256) this.roomChats.delete(this.roomChats.keys().next().value);
    if (!this.chatCleanup) {
      this.chatCleanup = setInterval(() => {
        for (const key of this.roomChats.keys()) this._chatRows(key);
        if (!this.roomChats.size) { clearInterval(this.chatCleanup); this.chatCleanup = null; }
      }, 15000);
      this.chatCleanup.unref();
    }
    return message;
  }

  _applyAction(room,member,user,data) {
    this.access.checkQuota(room.host_id, Buffer.byteLength(JSON.stringify(data)) + 1024);
    if (!['control', 'grab', 'release', 'pose-object', 'simulation', 'practice-command'].includes(data.type)) fail(400, 'Acción de sala no compatible.');
    if(member.role!=='host'&&data.type!=='release'){const authority=this.db.prepare('SELECT active,seen_at FROM studio_members WHERE room_id=? AND user_id=?').get(room.id,room.host_id);if(!authority||!authority.active||authority.seen_at<=this.now()-PRESENCE_MS)fail(409,'El creador de la sesión debe estar conectado para manipular objetos.','room_authority_offline');}
    const payload = {type: data.type};
    if(data.type==='practice-command'){
      if(!JSON.parse(room.state).practice)fail(400,'Esta sala no ejecuta una práctica.');
      if(typeof data.action!=='string'||!(/^[a-z][a-z0-9-]{0,63}$/).test(data.action))fail(400,'Operación de práctica inválida.');
      const fields=data.fields||{};
      if(!plain(fields)||Object.keys(fields).length>16||Object.entries(fields).some(([key,value])=>
        !(/^[a-z][a-zA-Z0-9]{0,39}$/).test(key)||['constructor','prototype'].includes(key)||
        !(typeof value==='string'&&value.length<=200||typeof value==='number'&&Number.isFinite(value)||typeof value==='boolean')))fail(400,'Campos de operación inválidos.');
      payload.action=data.action;payload.fields=fields;
    } else if (data.type === 'simulation') {
      if (member.role !== 'host') fail(403, 'Solo el anfitrión puede iniciar, pausar o reiniciar.', 'host_required');
      if (!['start', 'pause', 'resume', 'reset'].includes(data.action)) fail(400, 'Acción de simulación inválida.');
      payload.action = data.action;
      if (data.action === 'reset') this.db.prepare('DELETE FROM studio_locks WHERE room_id=?').run(room.id);
    } else {
      payload.objectId = id(data.objectId);
      const lock = this.db.prepare('SELECT * FROM studio_locks WHERE room_id=? AND object_id=? AND expires_at>?').get(room.id, payload.objectId, this.now());
      const hostRelease = data.type === 'release' && member.role === 'host';
      if (lock && lock.user_id !== user.id && !hostRelease) fail(409, 'Otra persona está manipulando este objeto.', 'object_locked');
      if (data.type === 'grab') {
        this.db.prepare(`INSERT INTO studio_locks VALUES(?,?,?,?) ON CONFLICT(room_id,object_id)
          DO UPDATE SET user_id=excluded.user_id,expires_at=excluded.expires_at`).run(room.id, payload.objectId, user.id, this.now() + LOCK_MS);
      } else if (data.type === 'release') {
        if (!lock || lock.user_id !== user.id && !hostRelease) fail(409, 'El objeto ya no está reservado por esta cuenta.', 'lock_expired');
        payload.ownerId = lock.user_id;
        if (hostRelease && data.reason !== undefined) payload.reason = text(data.reason, 1, 200);
        if (data.pose) payload.pose = pose(data.pose);
        if (data.containerId !== undefined) {
          payload.containerId = id(data.containerId);
          if (!payload.pose || payload.containerId === payload.objectId) fail(400, 'El depósito requiere una caja distinta y la posición de la carga.');
        }
        this.db.prepare('DELETE FROM studio_locks WHERE room_id=? AND object_id=?').run(room.id, payload.objectId);
      } else if (data.type === 'pose-object') {
        if (!lock || lock.user_id !== user.id) fail(409, 'Reserva el objeto antes de moverlo.', 'lock_required');
        payload.pose = pose(data.pose);
        this.db.prepare('UPDATE studio_locks SET expires_at=? WHERE room_id=? AND object_id=? AND user_id=?').run(this.now() + LOCK_MS, room.id, payload.objectId, user.id);
      } else {
        payload.action = text(data.action, 1, 64);
        if (data.scope !== undefined) {
          if (!['module', 'segment', 'line'].includes(data.scope)) fail(400, 'Ámbito de control inválido.');
          payload.scope = data.scope;
        }
        if (data.value !== undefined) {
          if (!['number', 'boolean', 'string'].includes(typeof data.value) || typeof data.value === 'string' && data.value.length > 200 || typeof data.value === 'number' && !Number.isFinite(data.value)) fail(400, 'Valor de control inválido.');
          payload.value = data.value;
        }
      }
    }
    const sequence = this._event(room.id, user.id, 'action', payload);
    return {sequence,accepted:true};
  }

  _event(roomId, userId, type, payload) {
    const room = this.db.prepare('SELECT next_sequence,host_id,state_sequence FROM studio_rooms WHERE id=?').get(roomId);
    const sequence = room.next_sequence;
    const encoded = JSON.stringify(payload);
    // Never evict an event the host has not checkpointed. Unapplied events
    // remain subject to the project's quota and drain in ordered batches.
    const retireBefore = Math.min(sequence - EVENT_BATCH + 1, room.state_sequence + 1);
    const retiredBytes = this.db.prepare('SELECT COALESCE(SUM(length(CAST(payload AS BLOB))),0) AS n FROM studio_room_events WHERE room_id=? AND sequence<?').get(roomId, retireBefore).n;
    this.access.checkQuota(room.host_id, Buffer.byteLength(encoded) - retiredBytes);
    this.db.prepare('INSERT INTO studio_room_events VALUES(?,?,?,?,?,?)').run(roomId, sequence, userId, type, encoded, this.now());
    this.db.prepare('UPDATE studio_rooms SET next_sequence=next_sequence+1 WHERE id=?').run(roomId);
    this.db.prepare('DELETE FROM studio_room_events WHERE room_id=? AND sequence<?').run(roomId, retireBefore);
    return sequence;
  }

  _roomResult(room, member, after = 0, revision, chatAfter) {
    this.db.prepare('DELETE FROM studio_locks WHERE expires_at<=?').run(this.now());
    this.db.prepare(`DELETE FROM studio_locks WHERE room_id=? AND user_id IN
      (SELECT user_id FROM studio_members WHERE room_id=? AND (active=0 OR seen_at<?))`).run(room.id, room.id, this.now() - PRESENCE_MS);
    const members = this.db.prepare(`SELECT m.*,u.username,u.display_name,u.avatar,u.image FROM studio_members m
      JOIN studio_users u ON u.id=m.user_id WHERE m.room_id=? AND m.active=1 ORDER BY m.role,m.user_id`).all(room.id);
    const latestSequence = room.next_sequence - 1;
    const oldest = this.db.prepare('SELECT MIN(sequence) AS first FROM studio_room_events WHERE room_id=?').get(room.id).first;
    const needsSnapshot = (revision === undefined ? after === 0 : revision !== room.revision) || oldest !== null && after < oldest - 1;
    const eventCursor = needsSnapshot ? room.state_sequence : after;
    if (needsSnapshot && oldest !== null && eventCursor < oldest - 1) {
      fail(409, 'El anfitrión debe actualizar el estado antes de recuperar esta sala.', 'room_snapshot_stale');
    }
    const events = this.db.prepare('SELECT * FROM studio_room_events WHERE room_id=? AND sequence>? ORDER BY sequence LIMIT ?').all(room.id, eventCursor, EVENT_BATCH);
    const sequence = events.length ? events[events.length - 1].sequence : eventCursor;
    const chat = chatAfter === undefined ? [] : this._chatRows(room.id);
    const start = chatAfter ? chat.findIndex(row => row.message.mid === chatAfter) + 1 : 0;
    return {id: room.id, code: room.code, name: room.name, projectId: room.project_id, projectRevision: room.project_revision,
      roomId: room.room_id, serverTime:this.now(), hostId: room.host_id, role: member.role, revision: room.revision, sequence, hasMore: sequence < latestSequence,
      chatEnabled: true, chat: chat.slice(start).filter(row => row.audience.has(member.user_id)).map(row => row.message),
      stateSequence: room.state_sequence,
      meeting:this.meetings.sync(room,members.filter(m=>m.seen_at>this.now()-PRESENCE_MS).map(m=>m.user_id)),
      authorityOnline:members.some(row=>row.user_id===room.host_id&&row.seen_at>this.now()-PRESENCE_MS),
      voice:this.media&&this.media.voice.state(room.id),
      needsSnapshot, state: needsSnapshot ? JSON.parse(room.state) : undefined,
      // Every poll carries snapshot revision so clients can retrieve it when a
      // host checkpoint advances even without a missing action in their cursor.
      participants: members.map(row => ({id: row.user_id, displayName: row.display_name, username: row.username,
        avatar: JSON.parse(row.avatar), profileImage: row.image, role: row.role,
        online: row.seen_at > this.now() - PRESENCE_MS, pose: row.pose && JSON.parse(row.pose)})),
      locks: this.db.prepare('SELECT object_id AS objectId,user_id AS userId,expires_at AS expiresAt FROM studio_locks WHERE room_id=?').all(room.id),
      events: events.map(row => ({sequence: row.sequence, userId: row.user_id, type: row.type, payload: JSON.parse(row.payload), at: row.created_at})),
      permissions: {save: member.role === 'host', reset: member.role === 'host', manage: room.host_id === member.user_id, manipulate: member.role !== 'observer'}};
  }

  async handle(req, res, pathname) {
    pathname = pathname || new URL(req.originalUrl || req.url, 'http://studio.invalid').pathname;
    if (pathname.startsWith('/api/')) pathname = pathname.slice(4);
    if (!/^\/studio(?:\/|$)/.test(pathname)) return false;
    if (this.requireSecureCookies && !(req.socket && req.socket.encrypted) && req.studioSecure !== true) fail(426, 'La API requiere HTTPS.', 'https_required');
    const parts = pathname.split('/').filter(Boolean).slice(1);
    const method = req.method;
    const url = new URL(req.originalUrl || req.url, 'http://studio.invalid');
    const send = (status, value) => this.json(res, status, value, method);
    const profilePhotoUpload=parts.length===2&&parts[0]==='profile'&&parts[1]==='photo'&&method==='POST';
    if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(method)) this.verifyWrite(req,profilePhotoUpload);
    const body = async (limit = 65536) => {
      const value = await this.readBody(req, limit, 'La solicitud de Studio supera el límite permitido.');
      object(value, limit);
      return value;
    };
    if (this.administration && await this.administration.handle(req, res, url, pathname)) return true;

    if (parts.length === 1 && parts[0] === 'me' && method === 'GET') {
      const user = this.user(req, false);
      const ownerConfigured=!!this.db.prepare("SELECT value FROM studio_settings WHERE key='owner'").get();
      send(200, {user: user && this._profile(user), configured: !!this.db.prepare('SELECT 1 FROM studio_users LIMIT 1').get(),
        registration: {enabled: ownerConfigured || this.allowBootstrapRegistration, invitationRequired: !!(ownerConfigured && this.administration && this.administration.policy().invitationOnly)},
        capabilities: {modules:this.modules.publicList(), projectLibraries:this.administration?.library.views(user) || {}, sceneFeatures: this.administration?.featurePolicy() || {}, accounts: true, avatars: AVATAR_BASES, recovery: false, rooms: true, roomReceipts: true, roomTransport: 'http-poll',roomRealtime:this.media&&this.media.capabilities(),maxRoomParticipants:this.roomLimit,
          checkpointVersion: 1, maxStateBytes: MAX_STATE_BYTES, sharedEditing: true, privateProjects: true, publicSceneCatalog: true}});
    } else if (parts.length === 1 && parts[0] === 'register' && method === 'POST') {
      if (!this.allowBootstrapRegistration && !this.db.prepare("SELECT value FROM studio_settings WHERE key='owner'").get()) fail(503, 'Configura el administrador con la herramienta local antes de registrar cuentas.', 'owner_setup_required');
      this._limit(req, 'register', 10, 3600000);
      const data = await body();
      const username = text(data.username, 3, 48).toLowerCase();
      if (!/^[a-z0-9][a-z0-9_.-]{2,47}$/.test(username)) fail(400, 'El usuario admite letras, números, punto, guion y guion bajo.');
      if (typeof data.password !== 'string' || data.password.length < 12 || data.password.length > 256) fail(400, 'Usa una contraseña de entre 12 y 256 caracteres.');
      if (this.db.prepare('SELECT 1 FROM studio_users WHERE username=?').get(username)) fail(409, 'Este usuario ya existe.', 'username_unavailable');
      const displayName = text(data.displayName || username, 1, 80);
      const presentation=data.avatarPresentation,base=defaultHumanBase(presentation);
      if(presentation!==undefined&&!base)fail(400,'La apariencia base del avatar no es compatible.');
      const initialAvatar=base?{...DEFAULT_AVATAR,base,presentation}:DEFAULT_AVATAR;
      const {salt, passwordHash} = await encodePassword(data.password);
      const userId = randomUUID();
      // Normal accounts create private projects within their quota. Invitation
      // codes can explicitly assign a read-only account instead.
      this.db.exec('BEGIN IMMEDIATE');
      try {
        const owner = this.db.prepare("SELECT value FROM studio_settings WHERE key='owner'").get();
        const invitation = owner && this.administration && this.administration.consumeRegistrationCode ? this.administration.consumeRegistrationCode(data.code) : null;
        this.db.prepare('INSERT INTO studio_users(id,username,salt,password_hash,display_name,avatar,image,preferences,role,created_at) VALUES(?,?,?,?,?,?,?,?,?,?)').run(userId, username, salt, passwordHash,
          displayName, JSON.stringify(initialAvatar), null, JSON.stringify({handedness: 'right', locomotion: 'smooth'}), invitation && invitation.role || 'creator', this.now());
        if (!owner) this.db.prepare("INSERT INTO studio_settings VALUES('owner',?)").run(userId);
        this.access.ensureUser(userId);
        if (invitation && this.administration && this.administration.recordRegistration) this.administration.recordRegistration(userId, invitation);
        this.db.exec('COMMIT');
      } catch (error) {
        this.db.exec('ROLLBACK');
        if (this.db.prepare('SELECT 1 FROM studio_users WHERE username=?').get(username)) fail(409, 'Este usuario ya existe.', 'username_unavailable');
        throw error;
      }
      send(201, {user: this._session(req, res, this.db.prepare('SELECT * FROM studio_users WHERE id=?').get(userId))});
    } else if (parts.length === 1 && parts[0] === 'login' && method === 'POST') {
      this._limit(req, 'login', 30, 15 * 60000);
      const data = await body();
      const username = text(data.username, 3, 48).toLowerCase();
      if (typeof data.password !== 'string' || data.password.length > 256) fail(401, 'Usuario o contraseña incorrectos.', 'invalid_credentials');
      const row = this.db.prepare('SELECT * FROM studio_users WHERE username=?').get(username);
      const {matches, replacement} = await verifyPassword(data.password, row);
      if (!matches) fail(401, 'Usuario o contraseña incorrectos.', 'invalid_credentials');
      if (replacement) {
        this.db.prepare('UPDATE studio_users SET salt=?,password_hash=? WHERE id=? AND salt=? AND password_hash=?')
          .run(replacement.salt, replacement.passwordHash, row.id, row.salt, row.password_hash);
      }
      send(200, {user: this._session(req, res, row)});
    } else if (parts.length === 1 && parts[0] === 'logout' && method === 'POST') {
      const user = this.user(req, false);
      if (user) this._expectedUser(req, user);
      const token = cookieToken(req);
      if (token) this.db.prepare('DELETE FROM studio_sessions WHERE token_hash=?').run(hash(token));
      if(user&&this.media)this.media.revokeUser(user.id);
      if(user)for(const roomId of this.roomChats.keys())this._forgetChat(roomId,user.id);
      this._cookie(req, res, '', 0);
      send(200, {ok: true});
    } else {
      const user = this.user(req);
      this._expectedUser(req, user);
      if(parts[0]==='practices'&&this.practices){
        this.modules.assert('sector.logistics-industrial');
        return this.practices.handle(req,res,parts,method,body,user,send);
      }
      if (parts.length === 1 && parts[0] === 'users' && method === 'GET') {
        if (!this._owner(user.id)) fail(403, 'Solo la cuenta propietaria administra los permisos.', 'owner_required');
        send(200, {users: this.db.prepare('SELECT * FROM studio_users ORDER BY created_at,rowid').all().map(row => this._profile(row))});
      } else if (parts.length === 3 && parts[0] === 'users' && parts[2] === 'role' && method === 'PUT') {
        if (!this._owner(user.id)) fail(403, 'Solo la cuenta propietaria administra los permisos.', 'owner_required');
        const targetId = id(parts[1]), data = await body();
        if (!['creator', 'viewer'].includes(data.role)) fail(400, 'Rol de cuenta no compatible.');
        if (this._owner(targetId)) fail(403, 'El permiso de la cuenta propietaria debe conservarse.', 'owner_protected');
        if (!this.db.prepare('SELECT 1 FROM studio_users WHERE id=?').get(targetId)) fail(404, 'La cuenta no existe.', 'not_found');
        this.db.prepare('UPDATE studio_users SET role=? WHERE id=?').run(data.role, targetId);
        send(200, {user: this._profile(this.db.prepare('SELECT * FROM studio_users WHERE id=?').get(targetId))});
      } else if (parts.length === 1 && parts[0] === 'profile' && method === 'PUT') {
        const data = await body();
        const displayName = data.displayName === undefined ? user.display_name : text(data.displayName, 1, 80);
        const avatarValue = data.avatar === undefined ? JSON.parse(user.avatar) : avatar(data.avatar);
        const preferenceValue = data.preferences === undefined ? JSON.parse(user.preferences) : preferences(data.preferences);
        // Images are existing binary imports, never arbitrary remote tracking URLs.
        let image = data.profileImage === undefined ? user.image : data.profileImage;
        if (image !== null) {
          if (typeof image !== 'string' || !/^\/api\/assets\/[a-f0-9]{64}$/.test(image)) fail(400, 'Selecciona una imagen importada en este servidor.');
          const asset = this.access.asset(user, image.slice('/api/assets/'.length));
          if (!/^image\/(?:png|jpeg|webp|gif|avif)$/.test(asset.mime)) fail(400, 'La imagen de perfil debe ser una imagen raster compatible.');
        }
        const imageHash = image && image.slice('/api/assets/'.length);
        const ownsImage = imageHash && this.db.prepare('SELECT 1 FROM studio_asset_owners WHERE user_id=? AND asset_hash=?').get(user.id, imageHash);
        const profileBytes = Buffer.byteLength(JSON.stringify(avatarValue) + JSON.stringify(preferenceValue) + (image || '')) - Buffer.byteLength(user.avatar + user.preferences + (user.image || ''));
        this.access.checkQuota(user.id, profileBytes + (imageHash && !ownsImage ? this.store.asset(imageHash).size : 0));
        if (imageHash && !ownsImage) this.db.prepare('INSERT INTO studio_asset_owners VALUES(?,?,?)').run(user.id, imageHash, this.now());
        this.db.prepare('UPDATE studio_users SET display_name=?,avatar=?,image=?,preferences=? WHERE id=?')
          .run(displayName, JSON.stringify(avatarValue), image, JSON.stringify(preferenceValue), user.id);
        send(200, {user: this._profile(this.db.prepare('SELECT * FROM studio_users WHERE id=?').get(user.id))});
      } else if(profilePhotoUpload){
        this._limit(req,'profile-photo-'+user.id,12,60000);
        send(201,{asset:await this.access.upload(user,req,{profilePhoto:true})});
      } else if (parts.length === 1 && parts[0] === 'progress' && method === 'GET') {
        const projectId = id(url.searchParams.get('projectId'));
        this.access.require(user, projectId);
        const rows = this.db.prepare('SELECT * FROM studio_progress WHERE user_id=? AND project_id=? ORDER BY mission_id').all(user.id, projectId);
        send(200, {progress: rows.map(row => ({projectId, missionId: row.mission_id, missionVersion: row.mission_version,
          value: JSON.parse(row.value), updatedAt: new Date(row.updated_at).toISOString()}))});
      } else if (parts.length === 1 && parts[0] === 'progress' && method === 'PUT') {
        const data = await body();
        const projectId = id(data.projectId), missionId = id(data.missionId), missionVersion = integer(data.missionVersion, 1);
        this.access.require(user, projectId);
        const value = object(data.value, 32768);
        const oldValue = this.db.prepare('SELECT value FROM studio_progress WHERE user_id=? AND project_id=? AND mission_id=?').get(user.id, projectId, missionId);
        this.access.checkQuota(user.id, Buffer.byteLength(value) - (oldValue ? Buffer.byteLength(oldValue.value) : 0));
        const previous = this.db.prepare('SELECT mission_version FROM studio_progress WHERE user_id=? AND project_id=? AND mission_id=?')
          .get(user.id, projectId, missionId);
        if (previous && previous.mission_version !== missionVersion && data.replaceVersion !== true) fail(409, 'La versión de esta misión cambió. Confirma el reinicio de su progreso.', 'progress_incompatible');
        const now = this.now();
        this.db.prepare(`INSERT INTO studio_progress VALUES(?,?,?,?,?,?) ON CONFLICT(user_id,project_id,mission_id)
          DO UPDATE SET mission_version=excluded.mission_version,value=excluded.value,updated_at=excluded.updated_at`)
          .run(user.id, projectId, missionId, missionVersion, value, now);
        send(200, {progress: {projectId, missionId, missionVersion, value: JSON.parse(value), updatedAt: new Date(now).toISOString()}});
      } else if (parts.length === 1 && parts[0] === 'checkpoints' && method === 'GET') {
        const rows = this.db.prepare('SELECT * FROM studio_checkpoints WHERE user_id=? ORDER BY created_at DESC LIMIT 100').all(user.id);
        send(200, {checkpoints: rows.map(row => this._checkpoint(row))});
      } else if (parts.length === 1 && parts[0] === 'checkpoints' && method === 'POST') {
        const data = await body(MAX_STATE_BYTES + 16384);
        this._project(data.projectId, data.projectRevision, user);
        this._compatible(data.projectId, data.projectRevision);
        if (data.version !== 1) fail(409, 'El formato de sesión no es compatible.', 'checkpoint_incompatible');
        const state = object(data.state);
        this.access.checkQuota(user.id, Buffer.byteLength(state));
        const checkpointId = randomUUID();
        this.db.prepare('INSERT INTO studio_checkpoints VALUES(?,?,?,?,?,?,?,?,?)').run(checkpointId, user.id,
          data.projectId, data.projectRevision, 1, text(data.name, 1, 120), id(data.roomId), state, this.now());
        // Bounded retention per account avoids indefinitely growing snapshots.
        this.db.prepare(`DELETE FROM studio_checkpoints WHERE user_id=? AND id NOT IN
          (SELECT id FROM studio_checkpoints WHERE user_id=? ORDER BY created_at DESC,rowid DESC LIMIT 100)`).run(user.id, user.id);
        send(201, {checkpoint: this._checkpoint(this.db.prepare('SELECT * FROM studio_checkpoints WHERE id=?').get(checkpointId), true)});
      } else if (parts.length === 2 && parts[0] === 'checkpoints' && ['GET', 'DELETE'].includes(method)) {
        const row = this.db.prepare('SELECT * FROM studio_checkpoints WHERE id=? AND user_id=?').get(id(parts[1]), user.id);
        if (!row) fail(404, 'La sesión guardada no existe.', 'not_found');
        if (method === 'DELETE') {
          this.db.prepare('DELETE FROM studio_checkpoints WHERE id=? AND user_id=?').run(row.id, user.id);
          send(200, {ok: true});
        } else {
          this.access.require(user, row.project_id);
          this._compatible(row.project_id, row.project_revision);
          send(200, {checkpoint: this._checkpoint(row, true)});
        }
      } else if (parts.length === 1 && parts[0] === 'rooms' && method === 'GET') {
        const rooms = this.db.prepare(`SELECT r.*,m.role,u.display_name AS host_name FROM studio_rooms r
          JOIN studio_members m ON m.room_id=r.id JOIN studio_users u ON u.id=r.host_id
          WHERE m.user_id=? AND r.closed=0 ORDER BY r.created_at DESC,r.rowid DESC LIMIT 20`).all(user.id);
        send(200, {rooms:rooms.map(room => ({id:room.id,code:room.code,name:room.name,role:room.role,hostName:room.host_name,
          createdAt:new Date(room.created_at).toISOString(),authorityOnline:!!this.db.prepare('SELECT 1 FROM studio_members WHERE room_id=? AND user_id=? AND active=1 AND seen_at>?').get(room.id,room.host_id,this.now()-PRESENCE_MS),
          online:this.db.prepare('SELECT COUNT(*) AS n FROM studio_members WHERE room_id=? AND active=1 AND seen_at>?').get(room.id,this.now()-PRESENCE_MS).n}))});
      } else if (parts.length === 1 && parts[0] === 'rooms' && method === 'POST') {
        this._limit(req, 'room-create-' + user.id, 30, 3600000);
        const data = await body(MAX_STATE_BYTES + 16384);
        const current = this.user(req); this._expectedUser(req,current);
        if (current.id !== user.id) fail(409, 'La cuenta cambió durante la solicitud.', 'session_changed');
        if(data.practice!==undefined){
          this.modules.assert('sector.logistics-industrial');
          if(!this.practices)fail(400,'Este servidor no tiene el módulo de prácticas.');
          object(data.practice,32768);
        }
        const practice = data.practice ? this.practices.roomSetup(user,data.practice) : null;
        const project = practice ? this.access.practiceRoomTemplate() : this.access.roomProject(user, data.projectId, data.projectRevision, data.state?.lobby);
        if (!practice && this.access.roomSource(project.id)?.source_id==='practice-template') fail(400,'Configura la práctica antes de crear su sala.');
        this._compatible(project.id, project.revision);
        const sceneId = id(data.roomId);
        if (!project.document.rooms[sceneId]) fail(400, 'El escenario no pertenece a este proyecto.', 'room_scene_invalid');
        if(data.state!==undefined&&!plain(data.state))fail(400,'Se esperaba un objeto JSON.');
        const payload = {...data.state}; delete payload.practice;
        if(practice)payload.practice=practice;
        if(payload.lobby!==undefined && (practice || sceneId!=='hall' || !this.modules.publicList().some(row=>row.lobby===payload.lobby && row.id===this.modules.association(project.id)?.id)))
          fail(400,'El módulo no corresponde a esta sala.');
        this._museumState(payload);
        const state = object(payload);
        this.access.checkQuota(user.id, Buffer.byteLength(state));
        const roomId = randomUUID(), code = randomBytes(6).toString('hex').toUpperCase();
        const name = text(data.name || 'Sala compartida', 1, 100);
        this.db.prepare('INSERT INTO studio_rooms(id,code,host_id,project_id,project_revision,room_id,name,state,created_at) VALUES(?,?,?,?,?,?,?,?,?)')
          .run(roomId, code, user.id, project.id, project.revision, sceneId, name, state, this.now());
        this.db.prepare('INSERT INTO studio_members(room_id,user_id,role,seen_at) VALUES(?,?,?,?)').run(roomId, user.id, 'host', this.now());
        const context = this._room(roomId, user);
        send(201, {room: this._roomResult(context.room, context.member)});
      } else if (parts.length === 2 && parts[0] === 'rooms' && parts[1] === 'join' && method === 'POST') {
        this._limit(req, 'join', 60, 60000);
        const data = await body();
        const code = text(data.code, 12, 12).toUpperCase();
        const room = this.db.prepare('SELECT * FROM studio_rooms WHERE code=? AND closed=0').get(code);
        if (!room) fail(404, 'Código de sala incorrecto o sala cerrada.', 'room_not_found');
        if(!this.modules.visible(room.project_id))fail(403,'El módulo de la sala está desactivado.','module_disabled');
        // Active membership grants temporary project viewing through the host's
        // room code. Authoring still requires an explicit editor share.
        const previous = this.db.prepare('SELECT * FROM studio_members WHERE room_id=? AND user_id=?').get(room.id, user.id);
        const count = this.db.prepare('SELECT COUNT(*) AS count FROM studio_members WHERE room_id=? AND active=1 AND seen_at>?').get(room.id, this.now() - PRESENCE_MS).count;
        const limit=this.meetings.limit(room,this.roomLimit);
        if (count >= limit && (!previous || !previous.active || previous.seen_at <= this.now() - PRESENCE_MS)) fail(409, 'Esta sala alcanzó el límite de '+limit+' participantes.', 'room_full');
        const keepPlace=previous?.active && previous.role==='participant' && previous.seen_at>this.now()-PRESENCE_MS;
        const audience=count>=50 && limit>50 && !keepPlace;
        const role=room.host_id===user.id?'host':data.role==='observer'||audience?'observer':'participant';
        this.access.checkQuota(room.host_id, 1024);
        this.db.prepare(`INSERT INTO studio_members(room_id,user_id,role,active,pose,seen_at) VALUES(?,?,?,1,NULL,?)
          ON CONFLICT(room_id,user_id) DO UPDATE SET role=excluded.role,active=1,pose=NULL,seen_at=excluded.seen_at`)
          .run(room.id, user.id, role, this.now());
        this._forgetChat(room.id, user.id);
        if (role === 'observer') {
          this.db.prepare('DELETE FROM studio_locks WHERE room_id=? AND user_id=?').run(room.id, user.id);
          this.db.prepare('DELETE FROM studio_workshop_locks WHERE room_id=? AND user_id=?').run(room.id, user.id);
        }
        this._event(room.id, user.id, 'joined', {role});
        const context = this._room(room.id, user);
        send(200, {room: this._roomResult(context.room, context.member)});
      } else if (parts.length === 3 && parts[0] === 'rooms' && parts[2] === 'close' && method === 'POST') {
        await body(1024);
        const current = this.user(req); this._expectedUser(req,current);
        if (current.id !== user.id) fail(409, 'La cuenta cambió durante la solicitud.', 'session_changed');
        const room = this.db.prepare('SELECT * FROM studio_rooms WHERE id=? AND closed=0').get(id(parts[1]));
        if (!room) fail(404, 'La sala no está disponible.', 'room_not_found');
        if (room.host_id !== user.id) fail(403, 'Solo quien creó la sesión puede finalizarla.', 'host_required');
        const members = this.db.prepare('SELECT user_id FROM studio_members WHERE room_id=? AND active=1').all(room.id);
        this.db.exec('BEGIN IMMEDIATE');
        try {
          this.db.prepare("UPDATE studio_rooms SET closed=1,state='{}' WHERE id=?").run(room.id);
          this.db.prepare('UPDATE studio_members SET active=0 WHERE room_id=?').run(room.id);
          // A finished code cannot be resumed. Retire its transient payloads
          // so invisible closed rooms cannot permanently exhaust the account.
          for(const table of ['studio_meetings','studio_locks','studio_workshop_locks','studio_room_events','studio_room_receipts','studio_room_workshops'])this.db.prepare('DELETE FROM '+table+' WHERE room_id=?').run(room.id);
          this.practices?.retireRoomJournal?.(room.id);
          this.db.exec('COMMIT');
        } catch(error) { this.db.exec('ROLLBACK'); throw error; }
        this.roomChats.delete(room.id);
        this.workshop.retire(room.id);
        if (this.media) for (const member of members) this.media.revoke(room.id,member.user_id);
        send(200, {ok:true});
      } else if (parts.length >= 2 && parts[0] === 'rooms') {
        let {room, member} = this._room(parts[1], user, !(method === 'POST' && parts[2] === 'leave'));
        const roomBody = async limit => {
          const data = await body(limit), current = this.user(req);
          this._expectedUser(req, current);
          if (current.id !== user.id) fail(409, 'La cuenta cambió durante la solicitud.', 'session_changed');
          ({room, member} = this._room(parts[1], current));
          return data;
        };
        if (parts.length === 2 && method === 'GET') {
          const cursor = url.searchParams.get('after') || '0';
          if (!/^\d{1,16}$/.test(cursor)) fail(400, 'Cursor inválido.');
          const after = integer(Number(cursor));
          if (after > room.next_sequence - 1) fail(409, 'El cursor de la sala se reinició. Recupera su estado.', 'room_cursor_invalid');
          const revision = url.searchParams.get('revision');
          if (revision !== null && !/^\d{1,16}$/.test(revision)) fail(400, 'Revisión de sala inválida.');
          const chatAfter = url.searchParams.get('chatAfter');
          send(200, {room: this._roomResult(room, member, after, revision === null ? undefined : integer(Number(revision)), chatAfter ? id(chatAfter) : chatAfter ?? undefined)});
        } else if (parts.length === 3 && parts[2] === 'chat' && method === 'POST') {
          this._limit(req, 'room-chat-' + user.id, 15, 10000);
          const data = await roomBody(4096);
          send(200, {message: this._sendChat(room.id, user, data)});
        } else if(parts.length===3&&parts[2]==='workshop'&&method==='GET'){
          const since=url.searchParams.get('since');
          if(since!==null&&!/^\d{1,16}$/.test(since))fail(400,'Revisión de taller no válida.');
          const incremental=url.searchParams.get('changes')==='1'&&since!==null;
          const start=Date.now();
          if(incremental&&url.searchParams.get('wait')==='1'&&await this.workshop.wait(room.id,Number(since),res)){
            if(res.destroyed)return true;
            const current=this.user(req);
            if(current.id!==user.id)fail(409,'Cambió la cuenta.','session_changed');
            ({room,member}=this._room(room.id,current,false));
          }
          send(200,incremental?{...this.workshop.changes(room.id,Number(since)),waitMs:Date.now()-start}:
            this.workshop.read(room.id,since===null?undefined:since));
        } else if(parts.length===3&&parts[2]==='workshop'&&method==='POST'){
          this._limit(req,'room-workshop-'+user.id,180,10000);
          const importing=url.searchParams.get('import')==='1';
          if(importing){
            if(room.host_id!==user.id)fail(403,'Solo el anfitrión puede compartir una copia.');
            this._limit(req,'room-artwork-'+user.id,6,10000);
          }
          const data=await roomBody(importing?1500000:65536);
          if(importing&&data.action!=='open-artwork')fail(400,'Se esperaba una copia de arte.');
          send(200,this.workshop.apply(user,room,member,data));
        } else if(parts.length===3&&parts[2]==='meeting'&&method==='POST'){
          const data=await roomBody(1024);
          if(member.role==='observer'&&data?.action==='present')fail(403,'El atril está reservado para participantes.');
          const online=this.db.prepare('SELECT user_id FROM studio_members WHERE room_id=? AND active=1 AND seen_at>? ORDER BY role,user_id')
            .all(room.id,this.now()-PRESENCE_MS).map(m=>m.user_id);
          const meeting=this.meetings.sync(room,online,user.id,data);
          if(!meeting)fail(409,'La mesa está disponible en los lobbies de trabajo.');
          send(200,{meeting});
        } else if(parts.length===3&&parts[2]==='voice'&&method==='POST'){
          this._limit(req,'room-voice-'+user.id,60,60000);const data=await roomBody(2048);
          if(!this.media)fail(503,'El servicio de voz no está configurado.');
          send(200,{voice:await this.media.voice.command(req,user,room,data)});
        } else if(parts.length===3&&parts[2]==='media'&&method==='POST'){
          this._limit(req,'room-media-'+user.id,30,60000);
          await roomBody(1024);
          if(!this.media)fail(503,'El servidor de tiempo real aún no está configurado.','room_media_unconfigured');
          send(200,this.media.issue(req,user,room));
        } else if (parts.length === 3 && parts[2] === 'pose' && method === 'POST') {
          const data = await roomBody(4096), snapshot=pose(data);
          if(data.panorama!==undefined){
            try{
              snapshot.panorama=panoramaTour.presence(data.panorama,user.id===room.host_id);
              if(snapshot.panorama.route==='cloud'&&snapshot.panorama.guide)snapshot.guideAt=this.now();
            }
            catch(error){fail(400,error.message);}
          }
          this.db.prepare('UPDATE studio_members SET pose=?,seen_at=? WHERE room_id=? AND user_id=?').run(JSON.stringify(snapshot), this.now(), room.id, user.id);
          send(200, {ok: true});
        } else if (parts.length === 3 && parts[2] === 'state' && method === 'PUT') {
          const data = await roomBody(MAX_STATE_BYTES + 16384);
          if(!plain(data.state))fail(400,'Se esperaba un objeto JSON.');
          const incoming = {...data.state};delete incoming.practice;
          if(member.role !== 'host') fail(403, 'Solo el anfitrión puede guardar el estado compartido.', 'host_required');
          const {practice,lobby,museum}=JSON.parse(room.state);
          if(practice)incoming.practice=practice;
          // Host updates carry simulation deltas, not a new room identity.
          delete incoming.lobby;
          if(lobby)incoming.lobby=lobby;
          if(museum){
            incoming.museum ??= museum;
            this._museumState(incoming);
          }else delete incoming.museum;
          const state = object(incoming);
          this.db.exec('BEGIN IMMEDIATE');
          let sequence;
          try {
            ({room, member} = this._room(parts[1], user));
            if (member.role !== 'host') fail(403, 'Solo el anfitrión puede guardar el estado compartido.', 'host_required');
            if (integer(data.expectedRevision) !== room.revision) fail(409, 'El estado compartido cambió; vuelve a consultarlo.', 'room_revision_conflict');
            const appliedSequence = integer(data.appliedSequence, room.state_sequence, room.next_sequence - 1);
            this.access.checkQuota(user.id, Buffer.byteLength(state) - Buffer.byteLength(room.state) + 1024);
            const updated = this.db.prepare('UPDATE studio_rooms SET state=?,state_sequence=?,revision=revision+1 WHERE id=? AND revision=?').run(state, appliedSequence, room.id, room.revision);
            if (updated.changes !== 1) fail(409, 'El estado compartido cambió; vuelve a consultarlo.', 'room_revision_conflict');
            sequence = this._event(room.id, user.id, 'state', {revision: room.revision + 1});
            this.db.exec('COMMIT');
          } catch (error) { this.db.exec('ROLLBACK'); throw error; }
          send(200, {revision: room.revision + 1, sequence});
        } else if (parts.length === 3 && parts[2] === 'action' && method === 'POST') {
          this._limit(req, 'room-action-' + user.id, 240, 10000);
          const data = await roomBody(16384);
          if (member.role === 'observer') fail(403, 'Los observadores no manipulan objetos.', 'observer_readonly');
          const channel=data.type==='pose-object'?undefined:'action';
          const result=mutateRoom(this,room,user,channel,data,()=>this._applyAction(room,member,user,data));
          send(200,result);
        } else if (parts.length === 3 && parts[2] === 'leave' && method === 'POST') {
          // Leaving and releasing leases must remain possible at a full quota.
          try { this._event(room.id, user.id, 'left', {}); } catch (error) { if (error.code !== 'storage_quota_exceeded' && error.code !== 'project_quota_exceeded') throw error; }
          this.db.prepare('UPDATE studio_members SET active=0 WHERE room_id=? AND user_id=?').run(room.id, user.id);
          this._forgetChat(room.id, user.id);
          this.db.prepare('DELETE FROM studio_locks WHERE room_id=? AND user_id=?').run(room.id, user.id);
          this.db.prepare('DELETE FROM studio_workshop_locks WHERE room_id=? AND user_id=?').run(room.id,user.id);
          if(this.media)this.media.revoke(room.id,user.id);
          // The host can reconnect with the invitation code. The durable room
          // stays available; guests see host online=false and pause authority.
          send(200, {ok: true});
        } else fail(404, 'Ruta de Studio no encontrada.', 'not_found');
      } else fail(404, 'Ruta de Studio no encontrada.', 'not_found');
    }
    return true;
  }
}

module.exports = {StudioService, DEFAULT_AVATAR, AVATAR_BASES, COOKIE, LOCK_MS, PRESENCE_MS, MAX_STATE_BYTES};
