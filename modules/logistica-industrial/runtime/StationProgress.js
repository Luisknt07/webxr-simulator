import {captureSimulation, restoreSimulation} from './SimulationCheckpoint.js';

// Commit a complete turn in a single browser transaction. Never persist held
// objects or room credentials. Shared rooms already have a server checkpoint.
async function checkpoint(key, value) {
  const db = await new Promise((resolve, reject) => {
    const request = indexedDB.open('smarttwin-station-progress', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('turns');
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  try {
    return await new Promise((resolve, reject) => {
      const transaction = db.transaction('turns', value ? 'readwrite' : 'readonly');
      const store = transaction.objectStore('turns');
      const request = value ? store.put(value, key) : store.get(key);
      transaction.oncomplete = () => resolve(request.result);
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
    this.hasSave = false;
  }

  scope() {
    const {ctx, simulation} = this.monitors;
    const studio = ctx.studio, project = studio?.editor?.currentProject;
    const params = new URLSearchParams(globalThis.location?.search);
    return JSON.stringify([studio?.client?.user?.id || 'local', project?.id || params.get('scene') || 'demo',
      project?.revision || 0, simulation.roomId, ...['practice','caseId','mode','difficulty','executionMode','evaluation','settingsRef'].map(key => params.get(key))]);
  }

  async run(action) {
    if (this.busy) return;
    const {ctx, simulation, entries, extension} = this.monitors;
    const studio = ctx.studio, room = studio?.room, editor = studio?.editor;
    this.busy = true;
    this.message = action === 'save' ? 'Guardando…' : 'Buscando partida…';
    this.monitors.invalidate();
    try {
      if (room) {
        if (action !== 'save' || room.role !== 'host') throw Error('El anfitrión guarda la sesión desde esta sala.');
        await studio.publishRoom();
        this.message = 'Sala guardada. Puedes retomarla desde Mis sesiones recientes.';
        return;
      }
      const key = this.scope(), operations = extension?.operations;
      if (action === 'save') {
        const panels = Array.from(entries.values(), ({owner, frame}) => [
          owner.userData.editorId, frame.position.toArray(), frame.scale.toArray(), frame.quaternion.toArray()
        ]);
        const data = {simulation:captureSimulation(simulation), panels, savedAt:Date.now(),
          demo:operations?.exportLedger?.(), practice:editor?.practiceController?.roomLedger?.(),
          paused:ctx.demo?.paused ?? editor?.simulationPaused, position:ctx.cameraRig?.position.toArray(), heading:ctx.cameraRig?.quaternion.toArray()};
        await this.storage(key, data);
        if (this.scope() !== key || this.monitors.progress !== this) return;
        this.hasSave = true;
        this.message = 'Progreso guardado en este navegador.';
      } else {
        const data = await this.storage(key);
        if (this.scope() !== key || ctx.studio?.room || this.monitors.progress !== this) return;
        this.hasSave = !!data;
        if (!data) throw Error('Todavía no has guardado una partida en este escenario.');
        if (action === 'status') { this.message = 'Último guardado · ' + new Date(data.savedAt).toLocaleString(); return; }
        restoreSimulation(simulation, data.simulation, {reuse:true});
        operations?.applyLedger?.(data.demo);
        if (data.practice) editor?.practiceController?.applyRoomLedger?.(data.practice);
        if (ctx.demo?.setPaused) ctx.demo.setPaused(!!data.paused);
        else if (editor) editor.simulationPaused = !!data.paused;
        if (studio?.education?.seenEvents) for (const event of simulation.events) studio.education.seenEvents.add(event.id);
        if (ctx.cameraRig && data.position && data.heading) {
          ctx.cameraRig.position.fromArray(data.position);
          ctx.cameraRig.quaternion.fromArray(data.heading);
        }
        const placements = new Map(data.panels.map(([id, position, scale, rotation]) => [id, {position, scale, rotation}]));
        for (const {owner, frame, grip} of entries.values()) {
          const saved = placements.get(owner.userData.editorId);
          if (saved) {
            if (grip?.gesture) grip.end(grip.gesture.input, true);
            frame.position.fromArray(saved.position);
            frame.scale.fromArray(saved.scale);
            if (saved.rotation) frame.quaternion.fromArray(saved.rotation);
            else frame.quaternion.set(0,0,0,1);
            frame.updateWorldMatrix(true,true);
            if (grip) grip.moved = true;
          }
        }
        this.message = 'Partida reanudada · ' + new Date(data.savedAt).toLocaleString();
      }
    } catch (error) { this.message = error.message || 'No se pudo acceder a la partida.'; }
    finally { this.busy = false; if (this.monitors.progress === this) this.monitors.invalidate(); }
  }
}
