import test from 'node:test';
import assert from 'node:assert/strict';
import {RemoteVoiceProvider,voiceRequestContext} from '../RemoteVoiceProvider.js';
const deferred=()=>{let resolve;return {promise:new Promise(done=>resolve=done),resolve:value=>resolve(value)};};
async function fixture(t,handler){let identity='owner-a#1';const calls=[];const window={AbortController,setTimeout,clearTimeout,btoa:input=>Buffer.from(input,'binary').toString('base64'),fetch:async(url,options)=>{calls.push({url,options});if(url.endsWith('/status'))return Response.json({configured:true,authenticated:true,answer:true,speech:true,transcription:true,reason:'ready'});return handler?handler(url,options):Response.json({text:'Sigue el pasillo hasta S01.'});}};const provider=new RemoteVoiceProvider({window,backendAvailable:true,getIdentity:()=>identity});t.after(()=>provider.dispose());provider.state();await provider.refresh();return {provider,calls,setIdentity:value=>{identity=value;}};}
test('a static viewer makes no capability or AI requests',async t=>{let calls=0;const provider=new RemoteVoiceProvider({backendAvailable:false,window:{fetch(){calls++;}}});t.after(()=>provider.dispose());assert.equal(provider.state().answer,false);await provider.refresh();assert.equal(calls,0);await assert.rejects(provider.answerQuestion({query:'Ayuda'}),/no está configurada/);});

test('repeating recent speech reuses audio without provider requests and survives native input detachment',async t=>{
 const {provider,calls}=await fixture(t,()=>new Response(Uint8Array.from([1,2,3,4]),{headers:{'Content-Type':'audio/mpeg'}}));
 const first=await provider.synthesize({text:'Paso actual'});structuredClone(first.audio,{transfer:[first.audio]});
 const repeated=await provider.synthesize({text:'Paso actual'});assert.deepEqual([...new Uint8Array(repeated.audio)],[1,2,3,4]);assert.equal(calls.filter(row=>row.url.endsWith('/speech')).length,1);
 const cancelled=new AbortController();cancelled.abort();await assert.rejects(provider.synthesize({text:'Paso actual',signal:cancelled.signal}),/contexto/);assert.equal(calls.filter(row=>row.url.endsWith('/speech')).length,1);
 provider.speechCache.get('Paso actual').until=0;await provider.synthesize({text:'Paso actual'});assert.equal(calls.filter(row=>row.url.endsWith('/speech')).length,2);
});

test('speech reuse is bounded and released immediately on account changes and disposal',async t=>{
 const {provider,calls,setIdentity}=await fixture(t,()=>new Response(new Uint8Array(1024*1024),{headers:{'Content-Type':'audio/mpeg'}}));
 for(let index=0;index<6;index++)await provider.synthesize({text:'Frase '+index});assert.equal(provider.speechCache.size,4);assert.equal(provider.speechCacheBytes,4*1024*1024);
 setIdentity('owner-b#2');provider.state();assert.equal(provider.speechCache.size,0);await provider.refresh();await provider.synthesize({text:'Frase 5'});assert.equal(calls.filter(row=>row.url.endsWith('/speech')).length,7);provider.dispose();assert.equal(provider.speechCacheBytes,0);
});
test('questions send only same-origin bounded data, with account identity and short per-session history',async t=>{
 const {provider,calls}=await fixture(t);const snapshot={sessionKey:'project-one',projectId:'private-id',document:{secret:'private-world'},guidance:{spokenText:'Acércate despacio'},vehicle:{position:{x:1,z:2}},mission:{delivery:{id:'floor',code:'S01'}}};
 await provider.answerQuestion({query:'¿Dónde voy?',snapshot});await provider.answerQuestion({query:'¿Y después?',snapshot});const requests=calls.filter(row=>row.url.endsWith('/ask'));assert.equal(requests.length,2);assert.equal(requests[0].url,'/api/assistant/ask');assert.equal(requests[0].options.credentials,'same-origin');assert.equal(requests[0].options.headers['X-Studio-User'],'owner-a');assert(!requests[0].options.body.includes('private-id'));assert(!requests[0].options.body.includes('private-world'));assert.equal(JSON.parse(requests[1].options.body).history.length,2);
 await provider.answerQuestion({query:'Nueva misión',snapshot:{...snapshot,sessionKey:'project-two'}});assert.equal(JSON.parse(calls.filter(row=>row.url.endsWith('/ask')).at(-1).options.body).history.length,0);
});
test('question cancellation and a changed account reject late bodies and never retain old history',async t=>{
 const started=deferred(),release=deferred();const {provider,setIdentity}=await fixture(t,async()=>({ok:true,async json(){started.resolve();await release.promise;return {text:'Old private answer'};}}));
 const pending=provider.answerQuestion({query:'Ayuda',snapshot:{sessionKey:'private'}});await started.promise;assert.equal(provider.controllers.size,1,'The abort controller remains live until the response body settles.');setIdentity('owner-b#2');provider.state();release.resolve();await assert.rejects(pending,/contexto/);assert.equal(provider.history.length,0);
});
test('stopping synthesis cancels body reads before audio can be played',async t=>{
 const started=deferred(),release=deferred(),signal=new AbortController();const {provider}=await fixture(t,async()=>({ok:true,headers:new Headers({'content-type':'audio/mpeg'}),async arrayBuffer(){started.resolve();await release.promise;return new ArrayBuffer(16);}}));const pending=provider.synthesize({text:'Acércate',signal:signal.signal});await started.promise;assert.equal(provider.controllers.size,1);signal.abort();release.resolve();await assert.rejects(pending,/contexto/);assert.equal(provider.controllers.size,0);
});
test('microphone audio is bounded, encoded only for the authenticated server and discarded after use',async t=>{
 const {provider,calls}=await fixture(t,()=>Response.json({text:'¿Qué hago ahora?'}));const bytes=Uint8Array.from([0x1a,0x45,0xdf,0xa3]),audio=new Blob([bytes],{type:'audio/webm'});assert.equal((await provider.transcribe({audio})).text,'¿Qué hago ahora?');const request=calls.find(row=>row.url.endsWith('/transcribe')),body=JSON.parse(request.options.body);assert.deepEqual(Buffer.from(body.audio,'base64'),Buffer.from(bytes));assert.equal(body.mimeType,'audio/webm');await assert.rejects(provider.transcribe({audio:new Blob([new Uint8Array(2*1024*1024+1)])}),/doce segundos/);
});
test('only documented routes and typed, nonempty audio are accepted',async t=>{
 const replies=[new Response('unexpected'), new Response(null,{headers:{'Content-Type':'audio/mpeg'}})];
 const {provider,calls}=await fixture(t,()=>replies.shift());
 const initial=calls.length;
 await assert.rejects(provider.request('other'),/desconocida/);assert.equal(calls.length,initial);
 await assert.rejects(provider.synthesize({text:'Hola'}),/formato/);
 await assert.rejects(provider.synthesize({text:'Hola'}),/tamaño/);
 assert.equal(provider.speechCacheBytes,0);assert(calls.every(call=>call.options.redirect==='error'));
});
test('portable voice context excludes arbitrary document/account state',()=>{const result=voiceRequestContext({projectId:'p',user:{token:'secret'},content:'Contenido local',guidance:{text:'Paso'},mission:{delivery:{code:'S01'}},vehicle:{position:{x:2,z:4}}});assert.equal(result.projectId,undefined);assert.equal(result.user,undefined);assert.equal(result.content,'Contenido local');assert.equal(result.mission.delivery.code,'S01');assert.deepEqual(result.vehicle.position,{x:2,z:4});});
test('a recording from another account cannot be uploaded after delayed Blob reading',async t=>{const read=deferred(),{provider,calls,setIdentity}=await fixture(t);const audio={size:4,type:'audio/webm',arrayBuffer:()=>read.promise};const pending=provider.transcribe({audio});setIdentity('owner-b#2');read.resolve(Uint8Array.from([0x1a,0x45,0xdf,0xa3]).buffer);await assert.rejects(pending,/contexto/);assert.equal(calls.filter(row=>row.url.endsWith('/transcribe')).length,0);});
test('a public context cannot enable cloud conversation through an unrelated existing session cookie',async t=>{let calls=0;const provider=new RemoteVoiceProvider({backendAvailable:true,getIdentity:()=>'#0',window:{fetch(){calls++;return Promise.resolve(Response.json({configured:true,authenticated:true,answer:true,speech:true,transcription:true}));}}});t.after(()=>provider.dispose());assert.equal(provider.state().reason,'sign_in');await provider.refresh();assert.equal(provider.state().answer,false);assert.equal(calls,0);await assert.rejects(provider.answerQuestion({query:'Private question',snapshot:{sessionKey:'public'}}));assert.equal(provider.history.length,0);});
