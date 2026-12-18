import {browserVoicePort} from '../../../packages/voice-assistant/BrowserVoicePort.js';
import samplesManifest from '../../../packages/voice-assistant/assets/manifest.json';
import {createVoiceSnapshot} from './VoiceContext.js';

export function voicePort(ctx, options = {}) {
  const equipment = () => (ctx.editor?.simulation?.warehouseTerminal || ctx.demo?.simulation?.warehouseTerminal)?.equipment;
  return {
    ...browserVoicePort(ctx, {
      ...options,
      samples: samplesManifest.samples.map(row => ({id: row.id, label: row.title, text: row.text, src: row.file})),
      getSnapshot: () => createVoiceSnapshot(ctx, {
        editor: ctx.editor, simulation: ctx.demo?.simulation, driving: ctx.demo?.driving,
        document: options.getDocument?.(), project: options.getProject?.()
      })
    }),
    designCommand: query => equipment()?.command(query),
    equipmentContext: () => equipment()?.assistantContext(),
    enrichRemoteSnapshot: snapshot => ({...snapshot, equipmentAlternatives: equipment()?.assistantContext()})
  };
}
