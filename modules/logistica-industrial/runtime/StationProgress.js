import SceneProgress from '../../../packages/navigation-ui/SceneProgress.js';
import {captureSimulation, restoreSimulation} from './SimulationCheckpoint.js';

export default class StationProgress extends SceneProgress {
  constructor(monitors, storage) {
    super(monitors.ctx, storage);
    this.monitors = monitors;
    this.description = 'Crea una copia del recorrido con el progreso, los dibujos, la instalación y la posición de los paneles en este navegador.';
  }

  isCurrent() { return this.monitors.progress === this; }
  invalidate() { this.monitors.invalidate(); }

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
          drawings:this.workshop?.captureDrawings?.(),
          measures:this.workshop?.captureMeasures?.(),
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

  async restore(data, current) {
    const {ctx, simulation, entries, extension} = this.monitors;
    const studio = ctx.studio, editor = studio?.editor, operations = extension?.operations;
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
    if(data.drawings && this.workshop && !studio?.room){
      await this.workshop.send('restore-local-drawings',{drawings:data.drawings,measures:data.measures});
      if (!current()) return false;
    }
    this.workshop?.view?.restorePanelLayout?.(data.workshop);
  }
}
