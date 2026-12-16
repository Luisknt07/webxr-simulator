'use strict';
const {ApiError, plain} = require('./validation.js');

// Library preferences belong to the stored copy, never to an imported
// document, a published template or a historical revision.
class ProjectControls {
  constructor(db) {
    db.exec(`CREATE TABLE IF NOT EXISTS project_controls (
      kind TEXT NOT NULL, project_id TEXT NOT NULL, locked INTEGER NOT NULL,
      hidden INTEGER NOT NULL, version INTEGER NOT NULL, PRIMARY KEY(kind,project_id)
    )`);
    this.lookup = db.prepare('SELECT locked,hidden,version FROM project_controls WHERE kind=? AND project_id=?');
    this.write = db.prepare(`INSERT INTO project_controls VALUES(?,?,?,?,1)
      ON CONFLICT(kind,project_id) DO UPDATE SET locked=excluded.locked,hidden=excluded.hidden,version=version+1
      WHERE project_controls.version=?`);
    this.clear = db.prepare('DELETE FROM project_controls WHERE kind=? AND project_id=?');
  }
  read(kind, id) {
    const row = this.lookup.get(kind, id);
    return {locked:!!row?.locked, hidden:!!row?.hidden, controlVersion:row?.version ?? 0};
  }
  assertWritable(kind, id) {
    if (this.read(kind,id).locked) throw new ApiError(423,'Desbloquea el proyecto antes de modificarlo o eliminarlo.','project_locked');
  }
  check(project, current, payload) {
    if (payload.expectedRevision !== project.revision || payload.expectedControlVersion !== current.controlVersion)
      throw new ApiError(409,'El proyecto cambió. Actualiza la biblioteca.','revision_conflict');
  }
  update(kind, project, payload) {
    if (!plain(payload) || !['locked','hidden'].some(key => Object.hasOwn(payload,key)) ||
        Object.keys(payload).some(key => !['locked','hidden','expectedRevision','expectedControlVersion'].includes(key)) ||
        ['locked','hidden'].some(key => Object.hasOwn(payload,key) && typeof payload[key] !== 'boolean'))
      throw new ApiError(400,'Elige bloquear, desbloquear, ocultar o mostrar.','invalid_project_controls');
    const current = this.read(kind,project.id);
    this.check(project,current,payload);
    const saved = this.write.run(kind,project.id,Number(payload.locked ?? current.locked),
      Number(payload.hidden ?? current.hidden),current.controlVersion);
    if (!saved.changes) throw new ApiError(409,'La biblioteca cambió. Actualízala.','revision_conflict');
    return this.read(kind,project.id);
  }
}
module.exports = {ProjectControls};
