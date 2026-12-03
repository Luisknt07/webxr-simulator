import {defineFunction, defineModule} from '../contracts/index.js';
import {createVoiceAssistant} from './VoiceAssistant.js';
import {RemoteVoiceProvider} from './RemoteVoiceProvider.js';

export const voiceFunctionManifest = Object.freeze({
  id: 'assistant.voice', version: '1.0.0', capabilities: ['platform.voice'],
  provides: [{id: 'world.voice', version: '1.0.0'}],
  metadata: {title: 'Asistente de voz', description: 'Ayuda contextual en español, voz del navegador y muestras locales.'}
});
export const voiceModuleManifest = Object.freeze({id: 'shared.assistance', version: '1.0.0', metadata: {title: 'Asistencia compartida'}});

export function createVoiceFunction(options = {}) {
  const sessions = new WeakMap();
  return defineFunction({...voiceFunctionManifest,
    register(scope) {
      const port = scope.port('platform.voice') || {};
      const settings = {...options, ...(port.options || {}), ...port};
      const remote = settings.remote && scope.own(new RemoteVoiceProvider({window: settings.window, ...settings.remote}));
      if (remote) {
        settings.remoteProvider = remote;
        settings.remoteState = () => remote.state();
        settings.answerQuestion = request => remote.answerQuestion(settings.enrichRemoteSnapshot
          ? {...request, snapshot: settings.enrichRemoteSnapshot(request.snapshot)}
          : request);
        settings.synthesize = request => remote.synthesize(request);
        settings.transcribe = request => remote.transcribe(request);
      }
      const assistant = scope.own(createVoiceAssistant(settings));
      if (remote) {
        remote.onChange = () => assistant.emit();
        remote.state();
      }
      sessions.set(scope, assistant);
      scope.provide('world.voice', assistant);
      let elapsed = 0;
      scope.register('systems', 'guidance', {phase: 100, step(delta) {
        if (remote) {
          elapsed += Number.isFinite(delta) ? Math.max(0, delta) : 0;
          if (elapsed >= 1) { elapsed = 0; remote.state(); }
        }
        assistant.step(delta);
      }});
      if (typeof port.createUI === 'function') {
        const panel = port.createUI(assistant, scope);
        if (panel && typeof panel.dispose === 'function') scope.own(panel);
      }
    },
    pause(scope) { const assistant = sessions.get(scope); if (assistant) assistant.stop(); },
    stop(scope) { const assistant = sessions.get(scope); if (assistant) assistant.stop(); }
  });
}

export function createVoiceModule(options = {}) {
  return defineModule({...voiceModuleManifest, functions: [{...voiceFunctionManifest, load: async () => ({default: createVoiceFunction(options)})}]});
}
export default createVoiceModule;
