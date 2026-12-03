import AgentController from '../../../packages/assistant-core/AgentController.js';
import RemoteVoiceProvider from '../../../packages/voice-assistant/RemoteVoiceProvider.js';
import AssistantWorkspacePanel from '../../../packages/assistant-ui/AssistantWorkspacePanel.js';
import {isAssistantCommand} from '../../../packages/contracts/assistant-request.js';
import {createAssistantActions} from './AssistantActionBridge.js';

/** Host adapter: the portable agent and visual workspace own no industrial
 * state. Removing this optional function restores the voice-only experience. */
export function assistantPort(ctx){return {create({voice}){
 const actions=createAssistantActions(ctx),identity=()=>{const client=ctx.studio&&ctx.studio.client||ctx.editor&&ctx.editor.ctx.studio&&ctx.editor.ctx.studio.client;return (client&&client.user&&client.user.id||'')+'#'+(ctx.editor&&ctx.editor.accessView&&ctx.editor.accessView.identityGeneration||0);};
 const shared=voice.options.remoteProvider;
 const remote=shared||new RemoteVoiceProvider({window,backendAvailable:true,getIdentity:identity});let panel,disposed=false,elapsed=0;
 async function plan({signal,snapshot,...body}) {
   const equipmentAlternatives=voice.options.equipmentContext?.();
   const context=equipmentAlternatives?{...snapshot,equipmentAlternatives}:snapshot;
   return (await remote.request('agent',{...body,snapshot:context},signal)).data;
 }
 const agent=new AgentController({
   registry:actions.registry,isVisible:()=>!!(panel&&panel.opened&&panel.tab==='visuals'),
   getScope:()=>({identity:actions.bridge.identity(),roomId:ctx.editor&&ctx.editor.roomId||''}),
   getSnapshot:()=>({...voice.snapshot(),...actions.snapshot()}),
   transport:{state:()=>remote.state(),ready:()=>remote.ready(),answer:request=>voice.options.answerQuestion?voice.options.answerQuestion(request):remote.answerQuestion(request),plan,
     research:async({signal,...body})=>(await remote.request('research',body,signal)).data},
   onBegin(query,{speak}){voice.adoptSnapshot(voice.snapshot());if(speak)voice.setEnabled(true);voice.stop(false);voice.value.question=query;voice.value.transcript='';voice.lastResponse=null;voice.emit();},
   onNarrate(text,source){voice.value.lastIntent='agent';voice.value.source=source;voice.lastResponse={intent:'answer',text};voice.speak(text.slice(0,700));},
   onError(message){voice.value.transcript=message;voice.value.status=message;voice.emit();},
   onStop(){voice.stop(false);}
 });
 const unsubscribe=shared?voice.subscribe(()=>agent.emit()):null;
 if(!shared)remote.onChange=()=>agent.emit();
 remote.state();panel=new AssistantWorkspacePanel({document:window.document,context:ctx,agent});panel.mount();ctx.assistantAgent=agent;ctx.assistantWorkspace=panel;
 agent.designCommand=voice.options.designCommand;
 const previous={requestAgent:voice.options.requestAgent,agentBusy:voice.options.agentBusy,stopAgent:voice.options.stopAgent};
 voice.options.requestAgent=query=>{if(isAssistantCommand(query))panel.open();return agent.ask(query);};voice.options.agentBusy=()=>agent.busy;voice.options.stopAgent=()=>agent.stop();
 return {agent,panel,step(delta){if(disposed)return;if(!shared){elapsed+=Number.isFinite(delta)?Math.max(0,delta):0;if(elapsed>=1){elapsed=0;remote.state();}}agent.step(delta);panel.step();},dispose(){if(disposed)return;disposed=true;unsubscribe?.();panel.dispose();agent.dispose();actions.dispose();if(!shared)remote.dispose();Object.assign(voice.options,previous);if(ctx.assistantAgent===agent)delete ctx.assistantAgent;if(ctx.assistantWorkspace===panel)delete ctx.assistantWorkspace;ctx.assistantPanelOpen=false;}};
}};}
export default assistantPort;
