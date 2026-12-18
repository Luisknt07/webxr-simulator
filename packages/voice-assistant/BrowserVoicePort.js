import VoiceAssistantPanel from './VoiceAssistantPanel.js';

// The scene provides its own read-only guidance. Browser services and the
// assistant UI follow the same lifecycle for a tour and a simulation.
export function browserVoicePort(ctx, options) {
  const dom = options.document || window.document;
  const identity=()=>{
    const client=ctx.studio?.client || ctx.editor?.ctx?.studio?.client;
    const id=options.getUserId ? options.getUserId() : client?.user?.id;
    return (id || '')+'#'+(ctx.editor?.accessView?.identityGeneration || 0);
  };
  const audio = () => ctx.sceneAudio || ctx.editor?.industrialAudio;
  return {window, document: dom, localHelp:options.localHelp, samples: options.samples || [], assetBaseURL: new URL('packages/voice-assistant/assets/', dom.baseURI).href,
    remote: {backendAvailable: options.backendAvailable === true, getIdentity: identity},
    getSnapshot: () => {
      const result = {...options.getSnapshot()};
      const xr = ctx.renderer && ctx.renderer.xr, session = xr && xr.getSession && xr.getSession();
      result.immersiveActive = !!(ctx.vrMode && xr && xr.isPresenting && session && (!session.visibilityState || session.visibilityState === 'visible'));
      result.hidden = ctx.vrMode ? !result.immersiveActive : !!dom.hidden;
      result.sessionKey=identity()+':'+result.sessionKey;
      return result;
    },
    getAudioContext: () => ctx.audioListener && ctx.audioListener.context,
    onDuck: active => audio()?.setNarrationDucking(active),
    createUI(assistant, scope) {
      const panel = new VoiceAssistantPanel({assistant, context: ctx, document: dom}); panel.mount();
      ctx.voiceAssistant = assistant; ctx.voicePanel = panel;
      scope.register('systems', 'interface', {phase: 110, step(delta) {
        if (panel.launcher) {
          const anchor = ctx.editor && ctx.editor.active && ctx.editor.toolbar || dom.querySelector('.studio-header-actions') || dom.querySelector('.viewer-header .header-actions') || dom.body;
          if (panel.launcher.parentNode !== anchor) anchor.appendChild(panel.launcher);
          if(panel.microphoneLauncher&&panel.microphoneLauncher.parentNode!==anchor)anchor.appendChild(panel.microphoneLauncher);
          panel.launcher.classList.toggle('voice-assistant-launcher-floating', anchor === dom.body);
          if(panel.microphoneLauncher)panel.microphoneLauncher.classList.toggle('voice-assistant-microphone-floating',anchor===dom.body);
        }
        panel.step(delta);
      }});
      scope.onDispose(() => {if (ctx.voiceAssistant === assistant) delete ctx.voiceAssistant; if (ctx.voicePanel === panel) delete ctx.voicePanel; ctx.voicePanelOpen = false; audio()?.setNarrationDucking(false);});
      return panel;
    }
  };
}
