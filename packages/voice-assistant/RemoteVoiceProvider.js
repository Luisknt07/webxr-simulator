const short=(value,max=700)=>typeof value==='string'?value.replace(/\s+/g,' ').trim().slice(0,max):'';
const facts=value=>{const result={};if(!value||typeof value!=='object')return result;for(const [key,item]of Object.entries(value).slice(0,30)){if(typeof item==='boolean'||typeof item==='number'&&Number.isFinite(item))result[key]=item;else if(typeof item==='string')result[key]=short(item,200);}return result;};
export function voiceRequestContext(snapshot={}){
 const result={};for(const key of ['objective','controls','content','nextStep'])result[key]=short(snapshot[key],key==='content'?1800:900);
 if(snapshot.equipmentAlternatives)result.equipmentAlternatives=short(snapshot.equipmentAlternatives,1200);
 const g=snapshot.guidance||snapshot.currentGuidance||{};result.guidance={text:short(g.spokenText||g.text,500),completed:g.completed===true,completionVerified:g.completionVerified===true,critical:g.critical===true};
 for(const key of ['mission','vehicle','route'])result[key]=facts(snapshot[key]);for(const key of ['pickup','delivery'])if(snapshot.mission&&snapshot.mission[key])result.mission[key]=facts(snapshot.mission[key]);if(snapshot.vehicle&&snapshot.vehicle.position)result.vehicle.position=facts(snapshot.vehicle.position);return result;
}
/** Same-origin capability adapter. Never accepts a provider URL or an API key.
 * Questions and audio exist only while requested; context resets on identity. */
export class RemoteVoiceProvider{
 constructor({window:win,backendAvailable=false,getIdentity=()=>'',onChange=()=>{}}={}){
  this.speechCache=new Map();this.speechCacheBytes=0;
  this.window=win||(typeof window==='undefined'?null:window);this.backendAvailable=backendAvailable===true;this.getIdentity=getIdentity;this.onChange=onChange;this.identity=null;this.controllers=new Set();this.history=[];this.contextKey='';this.disposed=false;this.status={configured:false,authenticated:false,answer:false,speech:false,transcription:false,reason:this.backendAvailable?'checking':'static_viewer'};
 }
 syncIdentity(){const identity=String(this.getIdentity()||'');if(this.disposed||identity===this.identity)return;this.identity=identity;this.pendingStatus=null;this.clearSpeechCache();this.history=[];this.contextKey='';for(const controller of this.controllers)controller.abort();this.controllers.clear();const bound=!!identity.split('#')[0];this.status={configured:false,authenticated:false,answer:false,speech:false,transcription:false,reason:this.backendAvailable?bound?'checking':'sign_in':'static_viewer'};if(this.backendAvailable&&bound)Promise.resolve().then(()=>{if(this.identity===identity&&this.status.reason==='checking')return this.refresh();}).catch(()=>{});}
 state(){this.syncIdentity();return {...this.status};}
 async request(kind,body,signal){
  if (!['status','ask','agent','research','speech','transcribe'].includes(kind)) throw Error('Operación de asistente desconocida.');
  if(this.disposed||!this.backendAvailable||!this.window||!this.window.fetch)throw Error('La IA no está disponible aquí. Puedes usar la guía local.');
  this.syncIdentity();const identity=this.identity;if(!identity.split('#')[0])throw Error('Abre tu espacio e inicia sesión para consultar la IA.');const Controller=this.window.AbortController||(typeof AbortController!=='undefined'?AbortController:null);if(!Controller)throw Error('Este navegador no permite cancelar consultas de voz.');const controller=new Controller(),abort=()=>controller.abort();if(signal){if(signal.aborted)controller.abort();else signal.addEventListener('abort',abort,{once:true});}this.controllers.add(controller);
  const schedule=this.window.setTimeout?this.window.setTimeout.bind(this.window):setTimeout,cancel=this.window.clearTimeout?this.window.clearTimeout.bind(this.window):clearTimeout,timer=schedule(abort,20000);
  try{const user=identity.split('#')[0],response=await this.window.fetch('/api/assistant/'+kind,{method:body===undefined?'GET':'POST',credentials:'same-origin',redirect:'error',cache:'no-store',headers:{...(body===undefined?{}:{'Content-Type':'application/json'}),...(user?{'X-Studio-User':user}:{})},...(body===undefined?{}:{body:JSON.stringify(body)}),signal:controller.signal});if(controller.signal.aborted||identity!==String(this.getIdentity()||'')||this.disposed)throw Error('La consulta cambió de contexto.');
   if(!response.ok){let message;try{message=(await response.json()).error;}catch(_){}throw Error(short(message)||'La IA no pudo responder. Usa la guía local.');}
   let data;
   if(kind==='speech'){
    const limit=4*1024*1024;
    if(response.headers.get('content-type')?.split(';')[0].trim().toLowerCase()!=='audio/mpeg')throw Error('El servidor devolvió un formato de audio inesperado.');
    if(Number(response.headers.get('content-length'))>limit)throw Error('El audio supera el límite.');
    const audio=await response.arrayBuffer();
    if(!audio.byteLength||audio.byteLength>limit)throw Error('El tamaño del audio no es válido.');
    data={audio,contentType:'audio/mpeg'};
   }else data=await response.json();
   this.current(identity,controller.signal);return {data,identity};
  }finally{cancel(timer);if(signal)signal.removeEventListener('abort',abort);this.controllers.delete(controller);}
 }
 ready(){const state=this.state();return ['checking','unavailable'].includes(state.reason)?this.refresh():Promise.resolve(state);}
 refresh(){
  this.syncIdentity();
  if(this.disposed||!this.backendAvailable||!this.identity.split('#')[0])return Promise.resolve(this.state());
  if(this.pendingStatus)return this.pendingStatus;
  const identity=this.identity;
  const pending=this.fetchStatus(identity).finally(()=>{if(this.pendingStatus===pending)this.pendingStatus=null;});
  this.pendingStatus=pending;
  return pending;
 }
 async fetchStatus(identity){try{const {data:value}=await this.request('status');if(this.disposed||identity!==String(this.getIdentity()||''))return this.state();this.status={configured:value.configured===true,authenticated:value.authenticated===true,answer:value.answer===true,agent:value.agent===true,search:value.search===true,speech:value.speech===true,transcription:value.transcription===true,reason:short(value.reason,40),voice:short(value.voice,40)};}catch(_){if(identity===this.identity)this.status={configured:false,authenticated:false,answer:false,speech:false,transcription:false,reason:'unavailable'};}if(!this.disposed)this.onChange();return {...this.status};}
 current(identity,signal){if(this.disposed||signal&&signal.aborted||identity!==String(this.getIdentity()||''))throw Error('La consulta cambió de contexto.');}
 async answerQuestion({query,snapshot={},history,signal}={}){
  this.syncIdentity();const identity=this.identity;
  if(!this.status.answer&&!(await this.ready()).answer)throw Error('La conexión con la IA no está disponible.');
  this.current(identity,signal);
  const key=String(snapshot.sessionKey||'');
  if(key!==this.contextKey){this.contextKey=key;this.history=[];}
  const {data:value}=await this.request('ask',{query:short(query,1024),snapshot:voiceRequestContext(snapshot),history:(history||this.history).slice(-4)},signal);
  this.current(identity,signal);if(key!==this.contextKey)throw Error('El escenario cambió durante la consulta.');
  const answer=short(value.text);if(!answer)throw Error('No se recibió una respuesta de la IA.');
  if(!history){this.history.push({role:'user',text:short(query,1024)},{role:'assistant',text:answer});this.history=this.history.slice(-4);}
  return {text:answer,source:'ai'};
 }
 clearSpeechCache(){this.speechCache.clear();this.speechCacheBytes=0;}
 async synthesize({text,signal}={}){
  this.syncIdentity();const identity=this.identity,input=short(text),now=Date.now();
  if(!this.status.speech&&!(await this.ready()).speech)throw Error('La voz natural no está disponible.');
  this.current(identity,signal);
  // Small, short-lived, account-scoped audio reuse. Copy on read: native
  // decodeAudioData can detach its input. Never cache questions or brain replies.
  for(const [key,row]of this.speechCache)if(row.identity!==identity||row.until<=now){this.speechCacheBytes-=row.audio.byteLength;this.speechCache.delete(key);}
  const cached=this.speechCache.get(input);if(cached)return {audio:cached.audio.slice(0),contentType:cached.contentType};
  const {data}=await this.request('speech',{text:input},signal);this.current(identity,signal);
  if(data.audio.byteLength<=4*1024*1024){
   // A simultaneous request for this text may have completed first.
   const previous=this.speechCache.get(input);if(previous){this.speechCacheBytes-=previous.audio.byteLength;this.speechCache.delete(input);}
   while(this.speechCache.size>=8||this.speechCacheBytes+data.audio.byteLength>4*1024*1024){const key=this.speechCache.keys().next().value,row=this.speechCache.get(key);if(!row)break;this.speechCacheBytes-=row.audio.byteLength;this.speechCache.delete(key);}
   this.speechCache.set(input,{identity,until:Date.now()+60000,audio:data.audio.slice(0),contentType:data.contentType});this.speechCacheBytes+=data.audio.byteLength;
  }
  return data;
 }
 async transcribe({audio,mimeType,signal}={}){if(!this.state().transcription)throw Error('El dictado del servidor no está configurado.');const capturedIdentity=this.identity;if(!audio||audio.size>2*1024*1024)throw Error('Usa una pregunta de doce segundos como máximo.');const bytes=new Uint8Array(await audio.arrayBuffer());this.current(capturedIdentity,signal);let binary='';for(let at=0;at<bytes.length;at+=8192)binary+=String.fromCharCode(...bytes.subarray(at,at+8192));const base64=this.window.btoa?this.window.btoa(binary):btoa(binary);this.current(capturedIdentity,signal);const {data:value,identity}=await this.request('transcribe',{audio:base64,mimeType:short(mimeType||audio.type,100)},signal);this.current(identity,signal);return {text:short(value.text,1024)};}
 dispose(){if(this.disposed)return;this.disposed=true;for(const controller of this.controllers)controller.abort();this.controllers.clear();this.clearSpeechCache();this.history=[];this.onChange=()=>{};}
}
export default RemoteVoiceProvider;
