'use strict';
const sketch = require('./sketch.cjs');
const surfaces = require('./workshop-surfaces.cjs');
// Object budgets cover interactive props. Ink is split into validated packets
// for transport and undo, never counted as a prop or a finite supply of ink.
const objectCount=(items,local=false)=>items.reduce((n,item)=>n+(item.kind==='stroke'||local&&item.canvasFormat?0:1),0);
const CANVASES={portrait:[.3,.4],square:[.5,.5],landscape:[.8,.6],large:[.6,.8],panorama:[1.2,.6]};
const MAX_ITEMS=160,MODULES={block:[1,1,1],wall:[2,2.5,.1],floor:[2,.12,2],column:[.3,2.5,.3],beam:[2,.2,.2]};
const KIND_LIMITS={board:12,browser:surfaces.maxBrowsers,facility:6,measure:40};
const ROOM_PRESENTATION_MONITOR_ID = 'room-presentation-monitor';
const STATION_VERSION=1,STATION_POSE={position:[-8.5,1.6,2.4],quaternion:[0,.7071067811865475,0,.7071067811865476]},BUILTIN_VIDEO='modules/logistica-industrial/practices/assets/tutorials/cedi-01-guide.mp4';
function fail(message){throw Error(message);}
function vector(value,size=3,limit=1000){if(!Array.isArray(value)||value.length!==size||value.some(n=>!Number.isFinite(n)||Math.abs(n)>limit))fail('Coordenadas no válidas.');return value.map(n=>Math.round(n*10000)/10000);}
function pose(value={}){const position=vector(value.position||[0,0,0]),quaternion=vector(value.quaternion||[0,0,0,1],4,1);if(Math.abs(Math.hypot(...quaternion)-1)>.01)fail('Orientación no válida.');return{position,quaternion};}
function webSource(input) {
  if (input === 'smarttwin://start') return {url:input,embed:'',type:'home'};
  if (input === 'smarttwin://tutorial') return {url:input,embed:'',type:'video',asset:BUILTIN_VIDEO};
  if (input === 'smarttwin://presentation') return {url:input,embed:'',type:'presentation'};
  if (typeof input !== 'string' || input.length > 2048) fail('Escribe una dirección HTTPS.');
  let u;
  try { u = new URL(input); } catch (_) { fail('Escribe una dirección HTTPS completa.'); }
  if (u.protocol !== 'https:' || u.username || u.password) fail('La dirección debe usar HTTPS y no contener credenciales.');
  const youtube = ['youtube.com','www.youtube.com','m.youtube.com','youtube-nocookie.com','www.youtube-nocookie.com'].includes(u.hostname);
  const player = 'https://www.youtube-nocookie.com/embed/';
  if (youtube && (u.pathname === '/playlist' || u.pathname === '/embed/videoseries')) {
    // Keep the shared link for opening the whole mix. Only send the list ID
    // to the player, never the tracking or playback options from a pasted URL.
    const list = u.searchParams.get('list');
    if (!list || !/^[\w-]{2,128}$/.test(list)) fail('La lista de YouTube no es válida.');
    return {url:u.href, embed:player+'videoseries?playsinline=1&rel=0&listType=playlist&list='+list, type:'youtube'};
  }
  let videoId;
  if (youtube) videoId = u.searchParams.get('v') || u.pathname.match(/^\/(?:embed|shorts|live)\/([\w-]{11})(?:\/|$)/)?.[1];
  else if (u.hostname === 'youtu.be') videoId = u.pathname.slice(1);
  if (videoId) {
    if (!/^[\w-]{11}$/.test(videoId)) fail('El enlace de YouTube no es válido.');
    return {url:'https://www.youtube.com/watch?v='+videoId,embed:player+videoId+'?playsinline=1&rel=0',type:'youtube'};
  }
  return {url:u.href,embed:u.href,type:/\.(mp4|webm|ogv)$/i.test(u.pathname)?'video':'website'};
}
function metrics(points,area=false){if(!Array.isArray(points)||points.length<(area?3:2)||points.length>64)fail('Selecciona '+(area?'tres o más':'dos')+' puntos.');const p=points.map(v=>vector(v));let length=0,normal=[0,0,0];for(let i=0;i<p.length-(area?0:1);i++){const a=p[i],b=p[(i+1)%p.length];length+=Math.hypot(...a.map((n,j)=>n-b[j]));if(area){normal[0]+=(a[1]-b[1])*(a[2]+b[2]);normal[1]+=(a[2]-b[2])*(a[0]+b[0]);normal[2]+=(a[0]-b[0])*(a[1]+b[1]);}}const magnitude=Math.hypot(...normal);if(area){if(magnitude<.000001)fail('El área requiere puntos no alineados.');const n=normal.map(v=>v/magnitude);if(p.some(a=>Math.abs(a.reduce((sum,v,j)=>sum+(v-p[0][j])*n[j],0))>.01))fail('El contorno del área debe estar en el mismo plano.');}if(area){const axis=normal.map(Math.abs).indexOf(Math.max(...normal.map(Math.abs))),flat=p.map(v=>v.filter((_,i)=>i!==axis)),cross=(a,b,c)=>(b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]);for(let i=0;i<flat.length;i++)for(let j=i+2;j<flat.length;j++){if(i===0&&j===flat.length-1)continue;const a=flat[i],b=flat[(i+1)%flat.length],c=flat[j],d=flat[(j+1)%flat.length];if(cross(a,b,c)*cross(a,b,d)<-1e-12&&cross(c,d,a)*cross(c,d,b)<-1e-12)fail('El contorno del área no debe cruzarse.');}}return{length,area:area?magnitude/2:0};}
function item(input){
  if(!input||!['board','stroke','measure','module','browser'].includes(input.kind))fail('Herramienta no válida.');
  const out={kind:input.kind,...pose(input),color:input.color||'#1268b5',label:String(input.label||'').trim().slice(0,100)};
  if(!/^#[a-fA-F0-9]{6}$/.test(out.color))fail('Color no válido.');
  if(input.kind==='module'){
    if(!Object.hasOwn(MODULES,input.module))fail('Módulo no válido.');
    out.module=input.module;out.size=vector(input.size||MODULES[out.module]);
    if(out.size.some(v=>v<.05||v>20))fail('Cada dimensión debe estar entre 0,05 y 20 metros.');
  }
  if(input.kind==='board'){
    if(input.layers!==undefined){
      if(!input.canvasFormat)fail('Las capas solo se guardan en un lienzo.');
      out.layers=sketch.layers.validate(input.layers);
    }
    out.size=[2.4,1.4,.06];
    if(input.canvasFormat!==undefined){
      if(typeof input.canvasFormat!=='string'||!Object.hasOwn(CANVASES,input.canvasFormat))fail('Formato de lienzo no válido.');
      out.canvasFormat=input.canvasFormat;
      out.size=[...CANVASES[input.canvasFormat],.04];
    }
  }
  if(input.kind==='stroke'){
    out.width=input.width??.008;
    if(!Number.isFinite(out.width)||out.width<sketch.minWidth(input.brush)||out.width>sketch.maxWidth(input.brush))fail('Grosor no válido.');
    if(input.surface!==undefined || input.faces!==undefined){
      if(input.boardId!==undefined || typeof input.surface!=='string' || !/^ink-[a-z0-9]{1,8}$/.test(input.surface) ||
         !Array.isArray(input.faces) || input.faces.length>256 || input.faces.length!==input.points?.length ||
         input.faces.some(f=>!Number.isSafeInteger(f)||f<0||f>100000000) ||
         input.shape!=='free' || input.line!=='solid')fail('Trazo de superficie no válido.');
      out.surface=input.surface;
      out.faces=input.faces.slice();
    }
    if(input.boardId!==undefined){
      if(typeof input.boardId!=='string'||!(/^[\w-]{1,80}$/.test(input.boardId)||surfaces.parseId(input.boardId)?.kind==='board'))fail('Pizarra no válida.');
      out.boardId=input.boardId;
    }
    if(input.strokeGroup!==undefined){
        if(typeof input.strokeGroup!=='string'||!(/^[\w-]{1,80}$/).test(input.strokeGroup))fail('Identificador de trazo no válido.');
        out.strokeGroup=input.strokeGroup;
    }
  }
  if(['stroke','measure'].includes(input.kind)){
    if(!Array.isArray(input.points)||input.points.length<(out.boardId||out.surface?1:2)||input.points.length>(input.kind==='stroke'?256:64))fail('Número de puntos no válido.');
    out.points=input.points.map(p=>vector(p));
    if(out.points.length>1&&!out.points.some(p=>Math.hypot(...p.map((v,i)=>v-out.points[0][i]))>.0001))fail('El trazo necesita puntos diferentes.');
    if(input.kind==='stroke')sketch.validate(input,out);
    if(input.kind==='measure'){
      if(input.unit!==undefined&&!['m','cm','mm'].includes(input.unit))fail('Unidad de medida no válida.');
      if(input.unit)out.unit=input.unit;
      out.area=input.area===true;
      if(input.dimension===true){
        if(out.area||out.points.length!==4)fail('La cota requiere un origen y tres extremos.');
        const axes=out.points.slice(1).map(point=>point.map((v,i)=>v-out.points[0][i]));
        const dimensions=axes.map(axis=>Math.hypot(...axis));
        for(let j=1;j<3;j++)for(let k=0;k<j;k++){
          const dot=axes[j].reduce((n,v,i)=>n+v*axes[k][i],0);
          if(Math.abs(dot)>.00025*(dimensions[j]+dimensions[k]))fail('Los ejes de la cota no son perpendiculares.');
        }
        out.dimension=true;
        out.metrics={dimensions};
      }else out.metrics=metrics(out.points,out.area);
    }
  }
  if(input.kind==='browser')Object.assign(out,webSource(input.url));
  return out;
}

// A path is one versioned measurement. Recompute the length from validated
// coordinates, keeping authorship, pose and display preferences on the server.
function editMeasure(target,data){
  if(target.kind!=='measure'||target.dimension||target.area)fail('Selecciona una distancia para editar sus puntos.');
  if(target.revision!==data.expectedRevision)fail('La medida cambió. Vuelve a seleccionar el punto.');
  const next=item({...target,points:data.points,unit:data.unit??target.unit});
  for(let i=1;i<next.points.length;i++){
    if(sketch.distance(next.points[i-1],next.points[i])<.0005)fail('Separa los extremos del tramo.');
  }
  return {...target,...next,revision:target.revision+1};
}

function sameBoardStroke(first, second, ownerId = second.ownerId) {
  return Boolean(first.kind==='stroke' && second.kind==='stroke' && second.strokeGroup && first.boardId === second.boardId && first.surface === second.surface && (first.paintLayer||1)===(second.paintLayer||1) &&
    first.strokeGroup === second.strokeGroup && first.ownerId === ownerId &&
    sketch.layers.channel(first)===sketch.layers.channel(second) && first.mask===second.mask);
}
function stationItems(value=STATION_POSE){const base=pose(value),[x,y,z,w]=base.quaternion,length=Math.hypot(x,y,z,w),qx=x/length,qy=y/length,qz=z/length,qw=w/length,shift=amount=>[base.position[0]+amount*(1-2*(qy*qy+qz*qz)),base.position[1]+amount*2*(qx*qy+qz*qw),base.position[2]+amount*2*(qx*qz-qy*qw)];return[{...item({kind:'board',label:'Pizarra · taller colaborativo',position:shift(-1.7),quaternion:base.quaternion}),stationSlot:'board'},{...item({kind:'browser',label:'Monitor web y presentaciones',url:'smarttwin://start',position:shift(1.7),quaternion:base.quaternion}),stationSlot:'browser'}];}
function savedItem(input){const value=item(input);
  // Offline copies retain anonymous per-artist eraser masks. Never accept
  // client-provided authors on the room create path, which calls item().
  if(value.kind==='stroke'&&Number.isSafeInteger(input.inkAuthor)&&input.inkAuthor>0)value.inkAuthor=input.inkAuthor;
  if(['board','browser'].includes(input.stationSlot)&&input.stationSlot===value.kind)value.stationSlot=input.stationSlot;return value;}
function browserStartMode(config) {
  const {startMode, startUrl} = config;
  if (startMode && startMode !== 'auto' && startMode !== 'url') return startMode;
  if (!startUrl) return 'home';
  return webSource(startUrl).type === 'website' ? 'website' : 'video';
}

function browserStartUrl(config) {
  const mode = browserStartMode(config);
  if (mode === 'guide') return 'smarttwin://tutorial';
  if (mode === 'presentation') return 'smarttwin://presentation';
  if (config.startUrl && (mode === 'website' || mode === 'video')) {
    const source = webSource(config.startUrl);
    if (source.type === mode || (mode === 'video' && source.type === 'youtube')) return source.url;
  }
  return 'smarttwin://start';
}

function projectItem(id, config, ownerId) {
  const kind = surfaces.kindOf(config.type), startUrl = kind === 'browser' ? browserStartUrl(config) : undefined;
  const surface = surfaces.kinds[kind], label = config.title || surface.label;
  const appearance = kind === 'browser' ? {startUrl, showGuide: config.showGuide, showAddress: config.showAddress, showShare: config.showShare,
    homeHeading: config.homeHeading, homeText: config.homeText, backgroundColor: config.backgroundColor, accentColor: config.accentColor}
    : kind === 'board' ? {backgroundColor: config.backgroundColor, pattern: config.pattern, penWidthMm: config.penWidthMm, allowDrawing: config.allowDrawing} : {};
  return {
    ...(kind === 'facility' ? {kind, label, ...pose()} : item({kind, label, color: config.color, url: startUrl})),
    id, ownerId, revision: 0, ...appearance
  };
}

function projectNavigation(item, url) {
  const {asset, playback, ...previous} = item;
  return {...previous, ...webSource(url), revision: item.revision + 1};
}

function monitorSource(item) {
  if (item.asset) return {label: 'Videoguía CEDI-01 · archivo incluido', location: item.asset};
  if (item.type === 'home') return {label: 'Bienvenida personalizada'};
  if (item.type === 'presentation') return {label: 'Pantalla compartida de la sala'};
  return {label: {youtube: 'YouTube', video: 'Archivo de video', website: 'Página web'}[item.type], location: item.url};
}

function typedAddress(value) {
  const text = typeof value === 'string' ? value.trim() : '';
  if (/^https:\/\//i.test(text)) return webSource(text).url;
  const authority = text.split(/[/?#]/, 1)[0];
  const host = /^(?:(?:[^.\s:@]+\.)+[^.\s:@]+|localhost|\[[\da-f:.]+\])(?::\d+)?$/i;
  if (host.test(authority)) return webSource('https://' + text).url;
  fail('Escribe una dirección válida, por ejemplo https://ejemplo.com.');
}

function videoPlayback(input, updatedAt) {
  const rate = input.rate ?? 1;
  if (typeof input.playing !== 'boolean' || !Number.isFinite(input.time) || input.time < 0 ||
      !Number.isFinite(rate) || rate < .25 || rate > 4) fail('Posición o velocidad de reproducción no válida.');
  return {playing: input.playing, time: Number(input.time.toFixed(3)), rate, updatedAt};
}

function playbackTime(playback, now) {
  if (!playback) return 0;
  return playback.time + (playback.playing ? Math.max(0, now - playback.updatedAt) / 1000 * (playback.rate || 1) : 0);
}

function isPresentationTarget(item) {
  return item?.kind === 'browser' && ['home','website','youtube','presentation'].includes(item.type);
}

// Shared by the client and room service, including edits to existing items.
// A release always goes through so a policy change cannot strand a lock.
function toolFeature(kind) {
 if (kind === 'measure') return 'meter';
 if (kind === 'stroke' || kind === 'board') return 'sketch';
}
module.exports={toolFeature,sketch,MAX_ITEMS,objectCount,CANVASES,KIND_LIMITS,MODULES,STATION_VERSION,STATION_POSE,BUILTIN_VIDEO,ROOM_PRESENTATION_MONITOR_ID,vector,pose,webSource,metrics,item,savedItem,editMeasure,sameBoardStroke,stationItems,surfaces,browserStartMode,projectItem,projectNavigation,monitorSource,typedAddress,videoPlayback,playbackTime,isPresentationTarget};
module.exports.InkHistory=require('./ink-history.cjs');
