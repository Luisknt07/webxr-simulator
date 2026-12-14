import StationSavesPanel from './StationSavesPanel.js';
import {captureSimulation, restoreSimulation} from './SimulationCheckpoint.js';

// Commit a complete turn in a single browser transaction. Never persist held
// objects or room credentials. Shared rooms already have a server checkpoint.
async function checkpoint(action, scope, value) {
  const db = await new Promise((resolve, reject) => {
    const request = indexedDB.open('smarttwin-station-progress', 3);
    request.onupgradeneeded = event => {
      request.result.createObjectStore('names');
      if (event.oldVersion >= 2) return;
      const history = request.result.createObjectStore('history', {autoIncrement:true});
      history.createIndex('bySceneAndTime', ['scope', 'data.savedAt']);
      if (!event.oldVersion) return;
      const cursor = request.transaction.objectStore('turns').openCursor();
      cursor.onsuccess = () => {
        const row = cursor.result;
        if (!row) return;
        history.add({scope:row.key, data:row.value});
        row.delete();
        row.continue();
      };
    };
    request.onsuccess = () => {
      request.result.onversionchange = () => request.result.close();
      resolve(request.result);
    };
    request.onerror = () => reject(request.error);
  });
  try {
    return await new Promise((resolve, reject) => {
      const writing = ['save','rename','delete'].includes(action);
      const transaction = db.transaction(['history','names'], writing ? 'readwrite' : 'readonly');
      const names = transaction.objectStore('names');
      const store = transaction.objectStore('history');
      let result;
      if (action === 'list') {
        result = [];
        const range = IDBKeyRange.bound([scope, 0], [scope, Number.MAX_SAFE_INTEGER]);
        const cursor = store.index('bySceneAndTime').openKeyCursor(range, 'prev');
        cursor.onsuccess = () => {
          const row = cursor.result;
          if (!row) return;
          const entry = {id:row.primaryKey, savedAt:row.key[1]};
          result.push(entry);
          const name = names.get(entry.id);
          name.onsuccess = () => { entry.name = name.result || ''; };
          row.continue();
        };
      } else if (action === 'save') {
        const {name, ...data} = value;
        const request = store.add({scope, data});
        request.onsuccess = () => {
          result = request.result;
          if (name) names.put(name, result);
        };
      } else {
        const id = action === 'rename' ? value.id : value;
        const request = store.get(id);
        request.onsuccess = () => {
          if (request.result?.scope !== scope) return;
          if (action === 'rename') names.put(value.name, id);
          else if (action === 'delete') { store.delete(id); names.delete(id); }
          result = action === 'read' ? request.result.data : true;
        };
      }
      transaction.oncomplete = () => resolve(result);
      transaction.onabort = () => reject(transaction.error || new Error('El navegador interrumpió el guardado.'));
    });
  } finally { db.close(); }
}

export default class StationProgress {
  constructor(monitors, storage = checkpoint) {
    this.monitors = monitors;
    this.storage = storage;
    this.message = '';
    this.busy = false;
    this.saves = [];
    this.listScope = '';
  }

  scope() {
    const {ctx, simulation} = this.monitors;
    const studio = ctx.studio, project = studio?.editor?.currentProject;
    const catalog = project?.catalogView;
    const params = new URLSearchParams(globalThis.location?.search);
    return JSON.stringify([studio?.client?.user?.id || 'local', catalog?.key || project?.id || params.get('scene') || 'demo',
      catalog?.revision ?? project?.revision ?? 0, simulation.roomId, ...['practice','caseId','mode','difficulty','executionMode','evaluation','settingsRef'].map(key => params.get(key))]);
  }

  get workshop() {
    const {ctx} = this.monitors;
    return ctx.workshop || ctx.studio?.workshop;
  }

  capture() {
    const {ctx, simulation, entries, extension} = this.monitors;
    const editor = ctx.studio?.editor, operations = extension?.operations;
    const panels = Array.from(entries.values(), ({owner, frame}) => [
          owner.userData.editorId, frame.position.toArray(), frame.scale.toArray(), frame.quaternion.toArray()
        ]);
    return {simulation:captureSimulation(simulation), panels, savedAt:Date.now(),
          workshopPanelPoses:this.workshop?.captureLocalPanelPoses(),
          workshop:this.workshop?.view?.capturePanelLayout?.(),
          demo:extension?.exportLedger?.() ?? operations?.exportLedger?.(), practice:editor?.practiceController?.roomLedger?.(),
          paused:ctx.demo?.paused ?? editor?.simulationPaused, position:ctx.cameraRig?.position.toArray(), heading:ctx.cameraRig?.quaternion.toArray()};
  }

  rememberOriginal() {
    const key = this.scope();
    if (this.originalScope === key || this.monitors.ctx.studio?.room) return;
    this.original = structuredClone(this.capture());
    this.originalScope = key;
  }

  openPanel() {
    if (!this.panel) this.panel = new StationSavesPanel(this);
    this.panel.open();
  }

  closePanel() { this.panel?.close(); }

  async run(action, saveId, name = '') {
    if (this.busy) return false;
    const {ctx, simulation, entries, extension} = this.monitors;
    const studio = ctx.studio, room = studio?.room, editor = studio?.editor;
    this.busy = true;
    this.message = ['save','new'].includes(action) ? 'Guardando…' : 'Cargando…';
    this.monitors.invalidate();
    try {
      if (room) {
        this.saves = [];
        this.listScope = '';
        if (action === 'status') { this.message = 'Consulta las salas guardadas en Sala grupal › Mis sesiones recientes.'; return true; }
        if (action !== 'save' || room.role !== 'host') throw Error('El anfitrión guarda la sesión desde esta sala.');
        await studio.publishRoom();
        this.message = 'Sala guardada. Puedes retomarla desde Mis sesiones recientes.';
        return true;
      }
      const key = this.scope(), operations = extension?.operations;
      const current = () => this.scope() === key && !ctx.studio?.room && this.monitors.progress === this;
      if (this.listScope !== key) this.saves = [];
      if (['save','new','duplicate'].includes(action)) {
        const data = action === 'new' ? this.original : action === 'duplicate' ? await this.storage('read', key, saveId) : this.capture();
        if (!current()) return false;
        if (!data && action === 'duplicate') throw Error('La escena guardada ya no está disponible.');
        if (!data || (action === 'new' && this.originalScope !== key)) throw Error('La escena original todavía se está preparando.');
        const savedAt = Date.now();
        const label = String(name).trim().slice(0,80) || ('Escena · ' + new Date(savedAt).toLocaleString());
        await this.storage('save', key, {...data, savedAt, name:label});
        if (!current()) return;
      }
      if (action === 'rename' || action === 'delete') {
        const label = String(name).trim().slice(0,80);
        if (action === 'rename' && !label) throw Error('Escribe un nombre para la escena.');
        const ok = await this.storage(action, key, action === 'rename' ? {id:saveId,name:label} : saveId);
        if (!current()) return;
        if (!ok) throw Error('Esta escena guardada ya no está disponible.');
      }
      if (action !== 'resume') {
        const saves = await this.storage('list', key);
        if (!current()) return;
        this.listScope = key;
        this.saves = saves;
        this.message = ({save:'Copia de la escena guardada en este navegador.',duplicate:'Copia guardada.',new:'Copia del original creada. Pulsa Abrir para usarla.',rename:'Nombre actualizado.',delete:'Escena guardada eliminada.'})[action] || '';
      } else if (action === 'resume') {
        if (saveId == null) throw Error('Elige una partida para reanudarla.');
        const data = await this.storage('read', key, saveId);
        if (!current()) return;
        if (!data) throw Error('La partida elegida ya no está disponible en este escenario.');
        restoreSimulation(simulation, data.simulation, {reuse:true});
        (extension?.applyLedger ? extension : operations)?.applyLedger?.(data.demo);
        if (data.practice) editor?.practiceController?.applyRoomLedger?.(data.practice);
        if (ctx.demo?.setPaused) ctx.demo.setPaused(!!data.paused);
        else if (editor) editor.simulationPaused = !!data.paused;
        if (studio?.education?.seenEvents) for (const event of simulation.events) studio.education.seenEvents.add(event.id);
        if (ctx.cameraRig && data.position && data.heading) {
          ctx.cameraRig.position.fromArray(data.position);
          ctx.cameraRig.quaternion.fromArray(data.heading);
        }
        const placements = new Map((data.panels || []).map(([id, position, scale, rotation]) => [id, {position, scale, rotation}]));
        for (const {owner, frame, grip, bar} of entries.values()) {
          const saved = placements.get(owner.userData.editorId);
          if (saved) {
            if (grip?.gesture) grip.end(grip.gesture.input, true);
            frame.position.fromArray(saved.position);
            frame.scale.fromArray(saved.scale);
            if (saved.rotation) frame.quaternion.fromArray(saved.rotation);
            else frame.quaternion.set(0,0,0,1);
            grip?.levelOrientation?.();
            bar?.setMode('open');
            frame.updateWorldMatrix(true,true);
            if (grip) grip.moved = true;
          }
        }
        if (data.workshopPanelPoses?.length && this.workshop) {
          await this.workshop.restoreLocalPanelPoses(data.workshopPanelPoses);
          if (!current()) return false;
        }
        this.workshop?.view?.restorePanelLayout?.(data.workshop);
        this.message = 'Partida reanudada · ' + new Date(data.savedAt).toLocaleString();
      }
      return true;
    } catch (error) { this.message = error.message || 'No se pudo acceder a la partida.'; return false; }
    finally { this.busy = false; if (this.monitors.progress === this) this.monitors.invalidate(); }
  }
}
