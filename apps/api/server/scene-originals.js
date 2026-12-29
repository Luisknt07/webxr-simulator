'use strict';

const {ApiError} = require('./validation');

const find = `SELECT * FROM studio_scene_originals
  WHERE catalog = ? AND scene_id = ? AND account_id = ?`;

function conflict() {
  throw new ApiError(409, 'El original cambió en otra ventana. Vuelve a abrir el escenario para cargar su última versión.', 'original_conflict');
}

class SceneOriginals {
  constructor(access) {
    this.access = access;
    this.db = access.db;
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS studio_scene_originals (
        catalog TEXT NOT NULL, scene_id TEXT NOT NULL, account_id TEXT NOT NULL,
        source TEXT NOT NULL, room_id TEXT NOT NULL, view_revision INTEGER NOT NULL,
        project_id TEXT UNIQUE NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
        PRIMARY KEY (catalog, scene_id, account_id)
      );
    `);
  }

  scope(user) { return this.access.admin(user) ? '' : user.id; }

  source(user, source, sceneId) {
    if (!user) throw new ApiError(401, 'Inicia sesión para abrir el escenario.', 'authentication_required');
    if (!['public', 'library'].includes(source) || !/^[a-zA-Z0-9-]{1,80}$/.test(sceneId)) {
      throw new ApiError(404, 'El escenario no existe.', 'not_found');
    }
    const base = source === 'public' ? this.access.publicProject(sceneId) : this.access.libraryProject(user, sceneId);
    const catalog = this.access.service.publicSceneId || source === 'public' && this.access.previewAllExamples() ? 'example' : source;
    return {catalog, source, scene_id: sceneId, room_id: base.allowedRoomIds[0], base};
  }

  row(scene, accountId) { return this.db.prepare(find).get(scene.catalog, scene.scene_id, accountId); }

  forProject(id) { return this.db.prepare('SELECT * FROM studio_scene_originals WHERE project_id=?').get(id); }

  metadata(scene, accountId) {
    return {source: scene.source, sceneId: scene.scene_id, roomId: scene.room_id, scope: accountId ? 'account' : 'workspace'};
  }

  viewIdentity(original) {
    return {key: 'catalog:' + original.project_id, revision: original.view_revision};
  }

  projection(document, roomId) {
    const result = this.access.projectProjection(document, roomId, (document.imports || []).map(item => item.id));
    const ids = new Set(result.imports.map(item => item.id)), used = new Set();
    const visit = value => {
      if (typeof value === 'string' && ids.has(value)) used.add(value);
      else if (value && typeof value === 'object') Object.values(value).forEach(visit);
    };
    visit(result.rooms); visit(result.studio);
    result.imports = result.imports.filter(item => used.has(item.id));
    return result;
  }

  open(user, source, sceneId, editing = false) {
    const scene = this.source(user, source, sceneId), accountId = this.scope(user);
    if (editing && user.role !== 'creator') throw new ApiError(403, 'Tu cuenta no tiene permiso para editar.', 'editor_forbidden');
    const own = this.row(scene, accountId);
    if (editing && own) {
      return {...this.access.get(user, own.project_id), catalogOriginal: this.metadata(scene, accountId)};
    }
    const published = own || this.row(scene, '');
    const baseline = published && this.access.store.getProject(published.project_id);
    const view = baseline ? {...scene.base, name: baseline.name, revision: published.view_revision,
      catalogView: this.viewIdentity(published), document: this.projection(baseline.document, scene.room_id)} : scene.base;
    if (!editing) return view;
    return {id: null, moduleId:scene.base.moduleId, name: view.name, revision: 0, document: view.document, catalogOriginal: this.metadata(scene, accountId),
      catalogView: view.catalogView || {key: scene.base.id, revision: scene.base.revision},
      access: {role: accountId ? 'owner' : 'admin', canEdit: true, canShare: false}};
  }

  save(user, source, sceneId, payload) {
    const scene = this.source(user, source, sceneId), accountId = this.scope(user);
    const row = this.row(scene, accountId);
    const expected = payload?.expectedRevision;
    if (row ? !Number.isSafeInteger(expected) || expected < 1 : expected !== 0) conflict();
    const original = row || {...scene, account_id: accountId, view_revision: scene.base.revision};
    const saved = this.access.save(user, row?.project_id || null, payload, original);
    return {...saved, catalogOriginal: this.metadata(scene, accountId)};
  }

  recordSave(original, projectId, document) {
    if (!document.rooms[original.room_id] || document.studio?.deletedScenes?.includes(original.room_id)) {
      throw new ApiError(400, 'El escenario debe conservar su nivel principal para poder abrirlo desde el catálogo.', 'original_room_required');
    }
    if (!original.project_id && this.row(original, original.account_id)) conflict();
    const latest = this.db.prepare('SELECT MAX(view_revision) AS revision FROM studio_scene_originals WHERE catalog=? AND scene_id=?')
      .get(original.catalog, original.scene_id).revision || 1;
    const revision = Math.max(latest, original.view_revision) + 1;
    if (original.project_id) {
      this.db.prepare('UPDATE studio_scene_originals SET view_revision=? WHERE project_id=?').run(revision, projectId);
    } else {
      this.db.prepare('INSERT INTO studio_scene_originals VALUES(?,?,?,?,?,?,?)')
        .run(original.catalog, original.scene_id, original.account_id, original.source, original.room_id, revision, projectId);
    }
  }

  canReadSharedAsset(user, hash) {
    if (!user) return false;
    const candidates = this.db.prepare(`SELECT DISTINCT s.* FROM studio_scene_originals s
      JOIN projects p ON p.id=s.project_id
      JOIN revisions r ON r.project_id=p.id AND r.revision=p.revision,
      json_each(r.document,'$.imports') i
      WHERE s.account_id='' AND json_extract(i.value,'$.sha256')=?`).all(hash);
    return candidates.some(row => {
      try { this.source(user, row.source, row.scene_id); }
      catch (error) { if (error.status === 404) return false; throw error; }
      const project = this.access.store.getProject(row.project_id);
      return this.projection(project.document, row.room_id).imports.some(record => record.sha256 === hash);
    });
  }
}

module.exports = {SceneOriginals};
