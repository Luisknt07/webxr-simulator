import registry from '../project-model/shared/scene-features.cjs';

// Reconcile optional functions through the same host for public tours, play
// and the editor. Serialize changes so a fast portal transition cannot leave
// a late assistant attached to the wrong room.
export function bindSceneFeatures(ctx, host, {workspace = false, getRoom, getModel, onChange}) {
  let lastRoom, lastEnvironment, lastRules, lastModel, lastProject;
  let activeVoice = false, activeAgent = false;
  let pending = Promise.resolve(), disposed = false;
  async function reconcile() {
    const next = ctx.sceneFeatures;
    if (disposed) return;
    if (activeAgent && !next.agent) {
      await host.remove('shared.intelligence');
      activeAgent = false;
    }
    if (disposed) return;
    if (activeVoice && !next.conversation) {
      await host.remove('shared.assistance');
      activeVoice = false;
    }
    if (disposed || next !== ctx.sceneFeatures) return;
    if (!activeVoice && next.conversation) {
      await host.activate('shared.assistance',{functions:['assistant.voice']});
      activeVoice = true;
    }
    if (disposed || next !== ctx.sceneFeatures) return;
    if (workspace && next.agent && !activeAgent) {
      await host.activate('shared.intelligence',{functions:['assistant.agent']});
      activeAgent = true;
    }
  }
  function sync() {
    const room = getRoom(), model = getModel(), project = ctx.editor?.currentProject?.id;
    const rules = ctx.studio?.client?.capabilities?.sceneFeatures || ctx.sceneFeaturePolicy;
    const environment = model?.studio?.environments?.find(entry => entry.roomId === room);
    if (disposed || (project === lastProject && room === lastRoom && model === lastModel && environment === lastEnvironment && lastRules === rules)) return pending;
    const previous = ctx.sceneFeatures;
    const next = registry.resolve(rules,environment?.features);
    const changed = room !== lastRoom || model !== lastModel || project !== lastProject;
    const policyChanged = rules !== lastRules;
    lastProject = project;
    lastRoom = room; lastModel = model; lastEnvironment = environment; lastRules = rules;
    ctx.sceneFeatures = next;
    ctx.jarvisMessage = environment?.jarvisMessage || '';
    if (changed || !next.conversation) {
      ctx.assistantWorkspace?.close();
      ctx.voicePanel?.close();
      ctx.voiceAssistant?.stop();
      ctx.voiceAssistant?.syncContext();
    }
    if (previous && ctx.editor?.industrialAudio?.running && ['ambience','machines','zones'].some(key=>previous[key] !== next[key])) {
      ctx.editor.industrialAudio.start(room);
    }
    if (!next.ambience) ctx.editor?.industrialAudio?.stopPreview();
    if (policyChanged) ctx.editor?.refreshFeatureControls?.();
    if (changed || !previous || ['jarvis','conversation','companion'].some(key=>previous[key] !== next[key])) {
      onChange(next,previous,changed);
    }
    pending = pending.then(reconcile).catch(error => {
      if (!disposed) {
        console.error('Error al cambiar las funciones de asistencia',error);
        ctx.editor?.toast('No se pudo actualizar Jarvis. Vuelve a abrir la sala.');
      }
    });
    return pending;
  }
  ctx.syncSceneFeatures = sync;
  return {sync, dispose() { disposed = true; delete ctx.syncSceneFeatures; }};
}
