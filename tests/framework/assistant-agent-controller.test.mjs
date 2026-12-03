import test from 'node:test';
import assert from 'node:assert/strict';
import AgentController from '../../packages/assistant-core/AgentController.js';
import ActionRegistry from '../../packages/assistant-core/ActionRegistry.js';
import {createHost} from '../../packages/core/index.js';
import {createAssistantModule} from '../../packages/assistant-core/module.js';
import {createVoiceModule} from '../../packages/voice-assistant/module.js';
const deferred=()=>{let resolve,reject;return {promise:new Promise((yes,no)=>{resolve=yes;reject=no;}),resolve:value=>resolve(value),reject:error=>reject(error)};};
const clone=value=>JSON.parse(JSON.stringify(value));
function fixture(t,{plans,agentEnabled=true,isVisible=()=>false,research,handlers={},maxSteps=8}={}){
 const scope={identity:'project-a@1#owner-a/1',roomId:'hall'},snapshot={...scope,authenticated:true,available:true,editable:true,mode:'editor',scenes:[{id:'hall',name:'Recepción'},{id:'sound',name:'Despacho'}],selected:{id:'box-1',name:'Caja'},guidance:{spokenText:'Acércate lentamente al pallet.'}},calls=[],requests=[],narrations=[];
 const registry=new ActionRegistry({getIdentity:()=>scope.identity,guard:execution=>{if(execution.definition.effect==='edit'&&!snapshot.editable)throw Error('No tienes permiso para editar.');}});
 for(const [name,callback]of Object.entries({get_context:()=>({...snapshot,...scope}),list_scenes:()=>({scenes:snapshot.scenes}),list_components:()=>({components:[snapshot.selected],total:1}),inspect_component:()=>({component:snapshot.selected}),select_component:args=>({selected:{id:args.componentId}}),update_component:args=>{snapshot.selected={...snapshot.selected,...args.patch};return {updated:clone(snapshot.selected),undoAvailable:true};},open_scene:args=>{scope.roomId=args.sceneId;return {opened:{id:args.sceneId}};},show_panel:args=>({panel:args.panel,opened:true}),get_telemetry:()=>({available:true,time:1,visuals:[{type:'chart',chartType:'table',title:'Velocidad medida',points:[{label:'Banda',value:1.25}],sourceKind:'measured',source:'Simulación actual'}]}),...handlers}))registry.register(name,async(args,execution)=>{calls.push({name,args:clone(args)});return callback(args,execution);});
 let turn=0;const transport={state:()=>({agent:agentEnabled,search:!!research}),plan:async request=>{requests.push(request);return typeof plans==='function'?plans(request,turn++):plans&&plans[turn++]||{text:'Listo.'};},research:research||(async()=>({results:[]}))};
 const controller=new AgentController({registry,getSnapshot:()=>({...snapshot,...scope}),getScope:()=>scope,transport,isVisible,maxSteps,onNarrate:(text,source)=>narrations.push({text,source})});t.after(()=>{controller.dispose();registry.dispose();});return {controller,registry,scope,snapshot,calls,requests,narrations,transport};
}
const call=(name,args={})=>({name,arguments:args});

test('actual questions go to conversation, keep follow-ups and isolate a different scene', async t => {
 const f=fixture(t), turns=[];
 f.transport.ready=async()=>({answer:true,agent:true});
 f.transport.answer=async({query,history})=>{turns.push({query,history});return {text:'Respuesta breve '+turns.length};};
 for(const query of ['¿Qué puedo hacer con un pallet?', '¿Y si está dañado?']) {
  assert.equal((await f.controller.ask(query)).source,'ai');
 }
 assert.deepEqual(turns[0].history,[]);
 assert.deepEqual(turns[1].history.map(row=>row.text),[turns[0].query,'Respuesta breve 1']);
 f.scope.roomId='sound';
 await f.controller.ask('¿Qué es una orden de compra?');
 assert.deepEqual(turns[2].history,[]);
 assert.equal(f.requests.length,0);
 assert.equal(f.calls.length,0);
});

test('project-specific questions keep read tools and disconnected questions explain sign-in', async t => {
 const f=fixture(t,{plans:[{toolCalls:[call('get_telemetry')]},{text:'La velocidad medida es 1,25.'}]});
 f.transport.ready=async()=>({answer:true,agent:true});
 f.transport.answer=async()=>{throw Error('Unexpected conversation request');};
 assert.match((await f.controller.ask('¿A qué velocidad va la banda seleccionada?')).text,/1,25/);
 assert.deepEqual(f.calls.map(row=>row.name),['get_telemetry']);
 f.transport.ready=async()=>({answer:false,agent:false,reason:'sign_in'});
 assert.match((await f.controller.ask('¿Para qué sirve un pallet?')).text,/Inicia sesión/);
 assert.match((await f.controller.ask('¿Qué hago ahora?')).text,/pallet/);
});

test('clear native tasks use guarded tools without paid reasoning even when AI is configured',async t=>{
 const f=fixture(t,{plans:()=>{throw Error('Native tasks must not invoke the paid brain.');}});
 for(const query of ['Jarvis, abre el inspector','Selecciona Caja','Asistente, renombra el seleccionado como Caja de Recepción','Consulta las variables de la simulación','Abre Despacho']){const result=await f.controller.ask(query,{speak:false});assert.equal(result.source,'local');assert.equal(result.error,undefined);}
 assert.equal(f.requests.length,0);assert.equal(f.snapshot.selected.name,'Caja de Recepción');assert.equal(f.scope.roomId,'sound');assert.equal(f.controller.scope.roomId,'sound');assert.deepEqual(f.calls.map(row=>row.name),['show_panel','list_components','select_component','update_component','get_telemetry','open_scene']);assert.equal(f.narrations.length,0);
});

test('native-first tasks preserve permission failures and never fall through to paid reasoning',async t=>{
 const f=fixture(t);f.snapshot.editable=false;const denied=await f.controller.ask('Renombra el seleccionado como Caja privada');assert.equal(denied.error,true);assert.match(denied.text,/permiso/);assert.equal(f.snapshot.selected.name,'Caja');assert.equal(f.requests.length,0);
});

test('compound or interpretive tasks still reach the model instead of being partially executed locally',async t=>{
 for(const query of ['Abre el inspector y explica el componente','Selecciona Caja y renombra el seleccionado como Otra','Busca y compara FIFO y LIFO','Analiza los cuellos de botella de la simulación','Investiga cómo mejorar la máquina seleccionada','Busca en internet una solución para este proyecto']){const f=fixture(t);const result=await f.controller.ask(query,{speak:false});assert.equal(result.source,'ai');assert.equal(f.requests.length,1);assert.equal(f.calls.length,0);}
});

test('explicit web lookup can return verified sources without a separate reasoning call',async t=>{
 const searches=[],f=fixture(t,{research:async request=>{searches.push(request);return {results:[{id:'source-native',title:'Fuente',url:'https://example.org/reference'}]};}});
 const result=await f.controller.ask('Jarvis, busca en internet almacenamiento FIFO',{speak:false});assert.equal(result.source,'local');assert.equal(f.requests.length,0);assert.equal(searches.length,1);assert.equal(searches[0].args.query,'almacenamiento FIFO');assert.equal(f.controller.results[0].type,'source');assert.equal(f.controller.results[0].verified,true);
});

test('the bounded agent observes components, performs an authorized edit and then produces its final response',async t=>{
 const f=fixture(t,{plans:[{toolCalls:[call('inspect_component',{componentId:'box-1'})]},{toolCalls:[call('update_component',{componentId:'box-1',patch:{name:'Caja terminada'}})]},{text:'Renombré la caja; puedes deshacer el cambio.'}]});
 const result=await f.controller.ask('Renombra la caja seleccionada como Caja terminada');assert.equal(result.source,'ai');assert.equal(result.actions,2);assert.equal(f.snapshot.selected.name,'Caja terminada');assert.deepEqual(f.calls.map(row=>row.name),['inspect_component','update_component']);assert.equal(f.requests[1].steps[0].result.component.id,'box-1');assert.equal(f.requests[2].steps[1].result.updated.name,'Caja terminada');assert.equal(f.controller.busy,false);assert.equal(f.controller.state().tools[1].status,'complete');assert.equal(f.narrations.length,1);
});
test('a read-only question cannot be promoted into an edit or a level navigation by model output',async t=>{
 for(const tool of [call('update_component',{componentId:'box-1',patch:{visible:false}}),call('open_scene',{sceneId:'sound'})]){
  const f=fixture(t,{plans:[{toolCalls:[tool]}]});const result=await f.controller.ask('¿Qué significa un almacén?');assert.equal(result.error,true);assert.equal(f.calls.length,0);assert.equal(f.scope.roomId,'hall');assert.equal(f.snapshot.selected.visible,undefined);assert(!f.requests[0].toolNames.includes('update_component'));assert(!f.requests[0].toolNames.includes('open_scene'));
 }
});
test('a question also cannot enter or leave the editing mode through the generic panel tool',async t=>{
 for(const panel of ['editor','viewer']){const f=fixture(t,{plans:[{toolCalls:[call('show_panel',{panel})]},{text:'Solo puedo explicar el concepto.'}]});await f.controller.ask('Explícame qué significa editar');assert.equal(f.calls.length,0);assert.equal(f.requests[1].steps[0].result.applied,false);assert.match(f.requests[1].steps[0].result.error,/no autorizó/);}
});
test('registry authority still rejects an explicitly requested edit when the host is a viewer',async t=>{
 const f=fixture(t,{plans:[{toolCalls:[call('update_component',{componentId:'box-1',patch:{visible:false}})]},{text:'El proyecto es de consulta.'}]});f.snapshot.editable=false;const result=await f.controller.ask('Oculta la caja');assert.equal(result.error,undefined);assert.equal(f.requests[1].steps[0].result.applied,false);assert.match(f.requests[1].steps[0].result.error,/permiso/);assert.equal(f.snapshot.selected.visible,undefined);
});
test('an unavailable or unauthorized editor context is rejected before model, tools or narration receive data',async t=>{
 const f=fixture(t,{plans:[{text:'This must never be requested'}]});f.snapshot.available=false;f.snapshot.content='Private data retained by another host service';const result=await f.controller.ask('Explica la escena');assert.equal(result.error,true);assert.equal(f.requests.length,0);assert.equal(f.calls.length,0);assert.equal(f.narrations.length,0);assert(!JSON.stringify(f.controller.state()).includes('Private data retained'));assert.equal(f.controller.busy,false);
});
test('stop cancels a pending model request and late text never reaches conversation or speech',async t=>{
 const pending=deferred(),f=fixture(t,{plans:()=>pending.promise});const asking=f.controller.ask('Explica el nivel');assert.equal(f.controller.busy,true);const signal=f.requests[0].signal;f.controller.stop();assert.equal(signal.aborted,true);pending.resolve({text:'Old answer must disappear'});assert.equal(await asking,false);assert.equal(f.narrations.length,0);assert(!JSON.stringify(f.controller.messages).includes('Old answer'));assert.equal(f.controller.busy,false);
});
test('a changed account clears retained conversation, visuals and pending results',async t=>{
 const pending=deferred(),f=fixture(t,{plans:()=>pending.promise});f.controller.publish({type:'summary',text:'Owner A private result'});const asking=f.controller.ask('Pregunta privada');f.scope.identity='project-b@2#owner-b/2';f.controller.step(.6);assert.equal(f.controller.results.length,0);assert.equal(f.controller.messages.length,0);assert.equal(f.controller.history.length,0);pending.resolve({text:'Owner A late answer'});assert.equal(await asking,false);assert.equal(f.controller.messages.length,0);assert.equal(f.controller.conversation,'');
});
test('account changes emit already-cleared conversation and visuals to subscribers, including before a late request settles',async t=>{
 const pending=deferred(),f=fixture(t,{plans:()=>pending.promise}),received=[];f.controller.syncContext();f.controller.history.push({role:'assistant',text:'Private owner A history'});f.controller.messages.push({role:'assistant',text:'Private owner A answer'});f.controller.publish({type:'summary',text:'Private owner A visual'});
 const asking=f.controller.ask('Private owner A pending query');const unsubscribe=f.controller.subscribe(state=>{if(f.scope.identity.includes('owner-b'))received.push(clone(state));});t.after(unsubscribe);
 f.scope.identity='project-b@2#owner-b/2';f.controller.step(.6);assert(received.length>=1,'The subscribed panel receives the cleared state immediately.');for(const state of received){assert.deepEqual(state.messages,[]);assert.deepEqual(state.results,[]);assert.deepEqual(state.tools,[]);assert.equal(state.busy,false);assert(!JSON.stringify(state).includes('Private owner A'));}
 pending.resolve({text:'Private owner A late reply'});assert.equal(await asking,false);for(const state of received)assert(!JSON.stringify(state).includes('Private owner A'));assert.equal(f.controller.history.length,0);assert.equal(f.controller.conversation,'');
});
test('an external level change cancels pending work while an agent-owned authorized level change updates its scope',async t=>{
 const pending=deferred(),f=fixture(t,{plans:()=>pending.promise});const asking=f.controller.ask('Describe la sala');f.scope.roomId='sound';f.controller.step(.6);pending.resolve({text:'Old room answer'});assert.equal(await asking,false);assert.equal(f.narrations.length,0);
 const opening=deferred(),owned=fixture(t,{plans:[{toolCalls:[call('open_scene',{sceneId:'sound'})]},{text:'Estás en Despacho.'}],handlers:{open_scene:async()=>{owned.scope.roomId='sound';await opening.promise;return {opened:{id:'sound'}};}}});const navigation=owned.controller.ask('Abre Despacho y explica el objetivo');await Promise.resolve();await Promise.resolve();owned.controller.step(.6);assert.equal(owned.controller.busy,true);opening.resolve();const result=await navigation;assert.equal(result.error,undefined);assert.equal(owned.controller.scope.roomId,'sound');assert.equal(owned.requests[1].snapshot.roomId,'sound');
});
test('equivalent repeated calls are stopped even when argument key ordering differs',async t=>{
 const f=fixture(t,{plans:[{toolCalls:[call('update_component',{componentId:'box-1',patch:{name:'Caja',visible:false}})]},{toolCalls:[call('update_component',{patch:{visible:false,name:'Caja'},componentId:'box-1'})]}]});const result=await f.controller.ask('Cambia el nombre y oculta la caja');assert.equal(result.error,true);assert.match(result.text,/repetida/);assert.equal(f.calls.length,1);
});
test('step budgets reject excessive actions and an empty model response cannot invent successful operations',async t=>{
 const limited=fixture(t,{maxSteps:2,plans:[{toolCalls:[call('get_context'),call('list_scenes'),call('get_telemetry')]}]});const tooMany=await limited.controller.ask('Analiza el proyecto');assert.equal(tooMany.error,true);assert.equal(limited.calls.length,0);
 const empty=fixture(t,{plans:[{text:''}]});const result=await empty.controller.ask('Explica el proyecto');assert.match(result.text,/No recibí/);assert.equal(result.actions,0);assert(!result.text.includes('completaron'));
});
test('measured visuals originate in local telemetry; illustrative and web charts retain explicit provenance',async t=>{
 const f=fixture(t,{plans:[{toolCalls:[call('get_telemetry')]},{toolCalls:[call('show_visual',{kind:'bar',title:'Ejemplo',labels:['A'],values:[5],basis:'illustrative'})]},{text:'Datos reales y ejemplo separados.'}]});await f.controller.ask('Analiza y muestra métricas');assert.equal(f.controller.results[0].sourceKind,'measured');assert.equal(f.controller.results[1].sourceKind,'modelled');assert.match(f.controller.results[1].source,/ilustrativo/);
 const invalid=fixture(t,{plans:[{toolCalls:[call('show_visual',{kind:'bar',title:'Sin fuente',labels:['A'],values:[5],basis:'web',sourceIds:['invented']})]},{text:'No hay fuentes.'}]});await invalid.controller.ask('Compara dos alternativas');assert.equal(invalid.controller.results.length,0);assert.equal(invalid.requests[1].steps[0].result.applied,false);
 const sourced=fixture(t,{research:async()=>({results:[{id:'source-1',url:'https://example.org/reference',title:'Reference',type:'chart'}]}),plans:[{toolCalls:[call('web_search',{query:'almacenamiento'})]},{toolCalls:[call('show_visual',{kind:'table',title:'Dato citado',labels:['A'],values:[7],basis:'web',sourceIds:['source-1']})]},{text:'Tabla con fuente.'}]});await sourced.controller.ask('Busca y compara almacenamiento');assert.equal(sourced.controller.results[0].type,'source');assert.equal(sourced.controller.results[1].sourceKind,'web');
});
test('local commands work without API keys, retain proper names and use real registered actions',async t=>{
 const f=fixture(t,{agentEnabled:false});await f.controller.ask('Jarvis, abre el inspector');assert.deepEqual(f.calls.at(-1),{name:'show_panel',args:{panel:'inspector'}});await f.controller.ask('Asistente, renombra el seleccionado como Caja de Recepción');assert.equal(f.snapshot.selected.name,'Caja de Recepción');await f.controller.ask('Jarvis, abre Despacho');assert.equal(f.scope.roomId,'sound');assert.equal(f.requests.length,0);
 const guide=await f.controller.ask('¿Qué hago ahora?');assert.equal(guide.text,'Acércate lentamente al pallet.');
});
test('video presentation rejects unrelated hosts and unsafe URL schemes',async t=>{
 for(const url of ['https://private.example/watch','javascript:alert(1)','https://user:password@youtube.com/watch?v=test']){const f=fixture(t,{plans:[{toolCalls:[call('show_video',{url})]},{text:'No se pudo mostrar ese video.'}]});await f.controller.ask('Muestra el video');assert.equal(f.controller.results.length,0);assert.equal(f.requests[1].steps[0].result.applied,false);}
});
test('live measured tables poll only while visible and idle, replace stable results, and make no model requests',async t=>{
 let visible=false,time=0;const f=fixture(t,{agentEnabled:false,isVisible:()=>visible,handlers:{get_telemetry:()=>({available:true,time:++time,visuals:[{type:'chart',chartType:'table',title:'Métrica',points:[{label:'Unidades',value:time}],sourceKind:'measured',source:'Simulación actual'}]})}});await f.controller.ask('Analiza el sistema',{speak:false});assert.equal(f.calls.length,1);assert.equal(f.controller.results.length,1);for(let i=0;i<20;i++)f.controller.step(.2);await Promise.resolve();assert.equal(f.calls.length,1);
 visible=true;f.controller.step(2);await Promise.resolve();await Promise.resolve();assert.equal(f.calls.length,2);assert.equal(f.controller.results.length,1);assert.equal(f.controller.results[0].points[0].value,2);assert.equal(f.controller.results[0].simulationTime,2);assert.equal(f.requests.length,0);f.controller.stop();f.controller.step(5);await Promise.resolve();assert.equal(f.calls.length,2);
});
test('late live telemetry cannot publish after a level change, cancellation or disposal',async t=>{
 const pending=deferred();let calls=0;const f=fixture(t,{agentEnabled:false,isVisible:()=>true,handlers:{get_telemetry:()=>++calls===1?{available:true,time:1,visuals:[{type:'chart',chartType:'table',title:'Métrica',points:[{label:'A',value:1}],sourceKind:'measured'}]}:pending.promise}});await f.controller.ask('Analiza el sistema');f.controller.step(2);await Promise.resolve();assert.equal(f.controller.livePending,true);f.scope.roomId='sound';f.controller.step(.6);pending.resolve({available:true,time:2,visuals:[{type:'chart',chartType:'table',title:'Stale result',points:[{label:'A',value:999}],sourceKind:'measured'}]});await Promise.resolve();await Promise.resolve();assert(!JSON.stringify(f.controller.results).includes('999'));assert.equal(f.controller.liveTelemetry,null);f.controller.dispose();assert.equal(f.controller.results.length,0);
});
test('the optional assistant module requires its declared port and releases pending work through host lifecycle',async()=>{
 const denied=createHost({catalog:[createVoiceModule(),createAssistantModule()],grants:['platform.voice'],ports:{'platform.voice':{}}});await assert.rejects(denied.activate('shared.intelligence'),error=>error.code==='capability_denied');await denied.dispose();
 const pending=deferred();let experience,disposed=0,steps=0,voice;
 const host=createHost({catalog:[createVoiceModule(),createAssistantModule()],grants:['platform.voice','platform.assistant'],ports:{'platform.voice':{},'platform.assistant':{create({voice:provided}){voice=provided;const registry=new ActionRegistry();registry.register('get_context',()=>({}));const agent=new AgentController({registry,getSnapshot:()=>({identity:'module-world',roomId:'hall'}),transport:{state:()=>({agent:true}),plan:()=>pending.promise}});experience={agent,step(delta){steps++;agent.step(delta);},dispose(){disposed++;agent.dispose();registry.dispose();}};return experience;}}}});
 await host.activate('shared.intelligence');assert(voice&&typeof voice.ask==='function');assert(host.status().services.some(row=>row.id==='world.assistant'));host.step(.6);assert(steps>0);const asking=experience.agent.ask('Explica el proyecto');await host.pause('shared.intelligence');assert.equal(experience.agent.busy,false);pending.resolve({text:'Late module answer'});assert.equal(await asking,false);await host.remove('shared.intelligence');assert.equal(disposed,1);assert.equal(experience.agent.disposed,true);assert(!host.status().services.some(row=>row.id==='world.assistant'));await host.dispose();assert.equal(disposed,1);
});
