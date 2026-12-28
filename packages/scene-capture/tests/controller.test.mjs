import test from 'node:test';
import assert from 'node:assert/strict';
import SceneCaptureController, {fitCaptureSize, fitFrame, normalizeCaptureRegion, captureFilename, chooseRecordingMime} from '../SceneCaptureController.js';

class Target {
    constructor() { this.listeners = new Map(); }
    addEventListener(name, fn) { const list = this.listeners.get(name) || []; list.push(fn); this.listeners.set(name, list); }
    removeEventListener(name, fn) { this.listeners.set(name, (this.listeners.get(name) || []).filter(row => row !== fn)); }
    fire(name, event = {}) { for (const fn of [...this.listeners.get(name) || []]) fn(event); }
    listenerCount() { return [...this.listeners.values()].reduce((total, rows) => total + rows.length, 0); }
}

function fixture(options = {}) {
    let time = 0, nextTimer = 1, context = {active:true,xr:false,identity:'user-a/project-a/scene-a'}, source;
    const timers = new Map(), buffers = [], recorders = [], streams = [], encoders = [];
    class Canvas extends Target {
        constructor(width = 1, height = 1) { super(); this.width = width; this.height = height; this.draws = []; this.pixel = 'empty'; this.context = {fillRect:()=>{}, drawImage:(input, ...args)=>{
            if (options.drawError) throw options.drawError;
            this.pixel = input.pixel; this.draws.push({pixel:input.pixel,args});
        }}; }
        getContext() { return options.no2d ? null : this.context; }
        toBlob(callback, type) { encoders.push({canvas:this,callback,type,pixel:this.pixel}); if (!options.deferBlob) callback(options.emptyBlob ? null : new Blob([this.pixel], {type})); }
        captureStream(fps) {
            const track = new Target(); track.kind = 'video'; track.stopped = false; track.requests = 0;
            track.stop = () => { track.stopped = true; track.fire('ended'); };
            if (!options.noRequestFrame) track.requestFrame = () => { track.requests++; };
            const audio = options.unexpectedAudio ? {kind:'audio',stopped:false,stop(){this.stopped=true;}} : null;
            const stream = {fps,track,audio,getTracks:()=>audio ? [track,audio] : [track],getVideoTracks:()=>[track],getAudioTracks:()=>audio ? [audio] : []}; streams.push(stream); return stream;
        }
    }
    class Recorder {
        static isTypeSupported(type) { return options.types ? options.types.includes(type) : options.mime ? type === options.mime : type === 'video/webm;codecs=vp8'; }
        constructor(stream, settings) {
            if (options.recorderThrows || options.badCodec === settings.mimeType) throw new Error('codec unavailable');
            this.stream = stream; this.settings = settings; this.mimeType = options.actualMime || settings.mimeType || 'video/webm'; this.state = 'inactive'; recorders.push(this);
        }
        start(slice) { if (options.startThrows) throw new Error('start failed'); this.slice = slice; this.state = 'recording'; }
        pause() { this.state='paused'; }
        resume() { this.state='recording'; }
        emit(data = new Blob(['video-frame'], {type:this.mimeType})) { if (this.ondataavailable) this.ondataavailable({data}); }
        stop() {
            this.state = 'inactive';
            if (options.hangStop) return;
            if (!options.emptyVideo) this.emit();
            if (this.onstop) this.onstop();
        }
    }
    const window = new Target(); window.Blob = Blob; window.MediaRecorder = options.noRecorder ? null : Recorder;
    window.setTimeout = (fn, delay) => { const id = nextTimer++; timers.set(id,{fn,at:time+delay}); return id; };
    window.clearTimeout = id => timers.delete(id);
    const document = new Target(); document.hidden = false; document.defaultView = window;
    document.createElement = tag => { assert.equal(tag,'canvas'); const canvas = new Canvas(); buffers.push(canvas); return canvas; };
    source = new Canvas(2560,1440); source.pixel = 'fresh-rendered-frame'; if (options.noStream) source.captureStream = undefined;
    const controller = new SceneCaptureController({document,window,getCanvas:()=>source,getContext:()=>context,label:()=>'<Almacén / privado?>',now:()=>time,...options.controller});
    const advance = ms => {
        time += ms;
        for (const [id, timer] of [...timers]) if (timer.at <= time) { timers.delete(id); timer.fn(); }
    };
    return {controller,document,window,Canvas,Recorder,buffers,recorders,streams,encoders,timers,advance,
        source:()=>source,removeSource:()=>{source=null;},replaceSource:()=>{source = new Canvas(800,600);},context:()=>context,setContext:value=>{context={...context,...value};},time:()=>time};
}

test('screen preparation only closes the camera, even without a browser video encoder',()=>{
    let closed=0;
    const f=fixture({noRecorder:true,controller:{closeCamera:()=>closed++}});
    const state=f.controller.getState();
    assert(!state.canIncludeMenus && state.canPrepareScreen && !state.canRecord);
    f.controller.prepareDeviceScreen();
    assert.equal(closed,1);
    assert(!f.controller.getState().busy);
    assert.equal(f.streams.length+f.recorders.length+f.encoders.length,0);
    f.setContext({xr:true});assert.throws(()=>f.controller.prepareDeviceScreen());
    f.setContext({xr:false,active:false});assert.throws(()=>f.controller.prepareDeviceScreen());
    assert.equal(closed,1);f.controller.dispose();
});

test('capture sizing preserves aspect without upscaling and uses bounded even video frames', () => {
    assert.deepEqual(fitCaptureSize(800,600),{width:800,height:600});
    assert.deepEqual(fitCaptureSize(7680,4320),{width:3840,height:2160});
    assert.deepEqual(fitCaptureSize(390,844,{maxWidth:1920,maxHeight:1080,even:true}),{width:390,height:844});
    assert.deepEqual(fitCaptureSize(853,479,{even:true}),{width:852,height:478});
    const bounds = fitCaptureSize(10000,10000); assert(bounds.width*bounds.height<=8294400);
    assert.deepEqual(fitFrame(900,1600,1920,1080),{x:656.25,y:0,width:607.5,height:1080});
    assert.throws(()=>fitCaptureSize(1,1,{even:true}),/pequeña/);
});

test('regions cannot read outside source pixels and exported filenames are local and honest', () => {
    assert.deepEqual(normalizeCaptureRegion({width:500,height:400},{x:100,y:50,width:1000,height:500}),{x:100,y:50,width:400,height:350});
    for (const region of [{x:-1,y:0,width:2,height:2},{x:0,y:0,width:Infinity,height:2},{x:0,y:0,width:0,height:2}]) assert.throws(()=>normalizeCaptureRegion({width:500,height:400},region));
    assert.match(captureFilename('../../Mi instalación:<script>', 'photo','image/png',new Date('2026-11-03T10:15:30Z')),/^smarttwin-Mi-instalacion-script-20261103-101530\.png$/);
    assert.match(captureFilename('x','video','video/mp4'),/\.mp4$/);
    assert.match(captureFilename('x','video','video/webm;codecs=vp8'),/\.webm$/);
    assert.equal(chooseRecordingMime({isTypeSupported:()=>false}),null);
    assert.equal(chooseRecordingMime(class Recorder {}),'');
});

test('PNG copies the fresh render synchronously, then encodes its detached buffer without source mutations', async () => {
    const f = fixture({deferBlob:true}), outputs=[]; f.controller.onCapture(value=>outputs.push(value));
    const source = f.source(), promise = f.controller.capturePhoto(); assert.equal(f.buffers.length,0);
    f.controller.afterRender(); assert.equal(f.buffers.length,1); assert.equal(f.buffers[0].draws[0].pixel,'fresh-rendered-frame');
    source.pixel = 'buffer-cleared-after-render';
    assert.equal(f.encoders[0].pixel,'fresh-rendered-frame');
    f.encoders[0].callback(new Blob([f.encoders[0].pixel],{type:'image/png'}));
    const result = await promise;
    assert.equal(await result.blob.text(),'fresh-rendered-frame'); assert.equal(result.mimeType,'image/png'); assert.equal(result.width,2560); assert.equal(result.height,1440);
    assert.deepEqual([source.width,source.height],[2560,1440]); assert.equal(outputs.length,1); assert.equal(f.buffers[0].width,1); assert.equal(f.timers.size,0);
    assert.equal(f.controller.getState().lastCapture.blob,undefined,'State never retains binary payload.'); f.controller.dispose();
});

test('asynchronous PNG is discarded on identity/source change before another render', async () => {
    for (const change of ['identity','source','xr','inactive']) {
        const f=fixture({deferBlob:true}),outputs=[]; f.controller.onCapture(value=>outputs.push(value));
        const promise=f.controller.capturePhoto(); f.controller.afterRender();
        if(change==='source') f.replaceSource(); else f.setContext(change==='identity'?{identity:'user-b/project-b'}:change==='xr'?{xr:true}:{active:false});
        f.encoders[0].callback(new Blob(['private frame'],{type:'image/png'}));
        await assert.rejects(promise,{name:'AbortError'}); assert.equal(outputs.length,0); assert.equal(f.controller.getState().lastCapture,null); f.controller.dispose();
    }
});

test('no fresh frame, browser encoding errors and null encodes fail visibly without leaks', async () => {
    const timeout=fixture(),promise=timeout.controller.capturePhoto(); timeout.advance(5001); await assert.rejects(promise,/fotograma/); assert.equal(timeout.timers.size,0); timeout.controller.dispose();
    const security=fixture({drawError:Object.assign(new Error('secret origin URL'),{name:'SecurityError'})}),secure=security.controller.capturePhoto(); security.controller.afterRender();
    await assert.rejects(secure,/recursos.*no permite/); assert.doesNotMatch(security.controller.getState().message,/secret/); security.controller.dispose();
    const empty=fixture({emptyBlob:true}),photo=empty.controller.capturePhoto(); empty.controller.afterRender(); await assert.rejects(photo,/guardar la foto/); empty.controller.dispose();
});

test('video starts only after a real frame, captures only video and freezes output dimensions on resize', async () => {
    const f=fixture(),outputs=[]; f.controller.onCapture(value=>outputs.push(value));
    const start=f.controller.startRecording(); assert.equal(f.recorders.length,0); assert.equal(f.controller.getState().preparing,true);
    f.controller.afterRender(); await start;
    const buffer=f.buffers[0],stream=f.streams[0],recorder=f.recorders[0];
    assert.equal(stream.fps,0); assert.equal(stream.track.requests,1); assert.equal(stream.getAudioTracks().length,0); assert.equal(recorder.slice,1000);
    assert.deepEqual([buffer.width,buffer.height],[2560,1440]); assert.deepEqual([f.source().width,f.source().height],[2560,1440]);
    assert.equal(recorder.settings.videoBitsPerSecond,28000000);
    f.source().width=900; f.source().height=1600; f.advance(100); f.controller.afterRender();
    assert.deepEqual([buffer.width,buffer.height],[2560,1440]); assert.deepEqual(buffer.draws[1].args,[0,0,900,1600,875,0,810,1440]);
    const result=await f.controller.stopRecording(); assert.equal(result.kind,'video'); assert.equal(result.frames,2); assert.equal(result.durationMs,100);
    assert.equal(result.mimeType,'video/webm;codecs=vp8'); assert.match(result.filename,/\.webm$/); assert.equal(outputs.length,1); assert(stream.track.stopped);
    assert.equal(stream.track.listenerCount(),0); assert.equal(f.timers.size,0); assert.equal(buffer.width,1); f.controller.dispose();
});

test('the fluid preset caps both orientations at full HD and keeps a smaller view native',async()=>{
    for(const [w,h,width,height] of [[3840,2160,1920,1080],[2160,3840,1080,1920],[390,844,390,844]]){
        const f=fixture({mime:'video/mp4'});
        Object.assign(f.source(),{width:w,height:h});
        const start=f.controller.startRecording('hd');f.controller.afterRender();
        assert.deepEqual(await start,{width,height,mimeType:'video/mp4'});
        await f.controller.stopRecording();f.controller.dispose();
    }
});

test('temporary recording budget is restored on completion, cancellation and failure',async()=>{
    for(const reason of ['stop','cancel','no2d','startThrows']){
        const calls=[];
        const f=fixture({[reason]:true,controller:{graphics:{setVideoCapture:value=>calls.push(value)}}});
        const started=f.controller.startRecording();
        if(reason==='cancel')f.controller.cancel();else f.controller.afterRender();
        if(reason==='stop'){await started;await f.controller.stopRecording();}
        else await assert.rejects(started);
        assert.deepEqual(calls,[true,false]);f.controller.dispose();
    }
});

test('MP4 takes priority over WebM and keeps up to UHD without upscaling or rotating the source', async () => {
    for (const [w,h,width,height,level,rate] of [
        [7680,4320,3840,2160,'33',45], [1440,2560,1440,2560,'32',28],
        [1920,1080,1920,1080,'28',16], [853,479,852,478,'28',6]
    ]) {
        const mime='video/mp4;codecs=avc1.6400'+level;
        const f=fixture({types:['video/mp4','video/webm;codecs=vp8',mime]});
        Object.assign(f.source(),{width:w,height:h});
        assert.equal(f.controller.getState().recordingFormat,'MP4');
        const start=f.controller.startRecording(); f.controller.afterRender();
        assert.deepEqual(await start,{width,height,mimeType:mime});
        assert.equal(f.recorders[0].settings.videoBitsPerSecond,rate*1000000);
        const result=await f.controller.stopRecording();
        assert.match(result.filename,/\.mp4$/);assert.equal(result.blob.type,mime);
        f.controller.dispose();
    }
});

test('an unavailable MP4 encoder falls back to the next working container with the correct extension', async () => {
    const f=fixture({types:['video/mp4','video/webm'],badCodec:'video/mp4'});
    const start=f.controller.startRecording();f.controller.afterRender();
    assert.equal((await start).mimeType,'video/webm');
    assert.equal(f.controller.getState().recordingFormat,'WebM');
    const result=await f.controller.stopRecording();
    assert.match(result.filename,/\.webm$/);assert.equal(f.streams.length,1);
    assert(f.streams[0].track.stopped);f.controller.dispose();
});

test('the fallback video stream uses bounded frame rate and follows actual MP4 support', async () => {
    const f=fixture({noRequestFrame:true,mime:'video/mp4',actualMime:'video/mp4'});
    const start=f.controller.startRecording(); f.controller.afterRender(); await start;
    assert.equal(f.streams.length,2); assert(f.streams[0].track.stopped); assert.equal(f.streams[1].fps,30);
    const result=await f.controller.stopRecording(); assert.match(result.filename,/\.mp4$/); assert.equal(result.mimeType,'video/mp4'); f.controller.dispose();
});

test('recording crosses the former time, byte and fragment limits until manual stop', async () => {
    const f=fixture(), outputs=[];
    f.controller.onCapture(value=>outputs.push(value));
    const start=f.controller.startRecording(); f.controller.afterRender(); await start;
    f.advance(7200000);
    const part=new Blob([new Uint8Array(128*1024)],{type:'video/webm'});
    for(let i=0;i<1050;i++) f.recorders[0].emit(part);
    const state=f.controller.getState();
    assert(state.recording); assert.equal(state.bytes,1050*part.size);
    assert.equal(outputs.length,0); assert.equal(f.timers.size,0);
    const result=await f.controller.stopRecording();
    assert.equal(result.durationMs,7200000); assert.equal(outputs.length,1);
    assert.equal(result.blob.size,state.bytes+'video-frame'.length);
    assert(f.streams[0].track.stopped); f.controller.dispose();
});

test('stale/hidden/XR/context-lost transitions never publish another account or invalid video', async () => {
    for(const transition of ['identity','xr','inactive','source','lost','dispose']) {
        const f=fixture(),outputs=[]; f.controller.onCapture(value=>outputs.push(value));
        const start=f.controller.startRecording(); f.controller.afterRender(); await start;
        const recorder=f.recorders[0],lateData=recorder.ondataavailable,lateStop=recorder.onstop;
        if(transition==='source')f.replaceSource(); else if(transition==='lost')f.source().fire('webglcontextlost',{preventDefault(){}}); else if(transition==='dispose')f.controller.dispose();
        else f.setContext(transition==='identity'?{identity:'other-account'}:transition==='xr'?{xr:true}:{active:false});
        f.controller.afterRender(); lateData({data:new Blob(['old account'],{type:'video/webm'})}); lateStop();
        assert.equal(outputs.length,0,transition); assert.equal(f.controller.getState().lastCapture,null); assert(f.streams[0].track.stopped); f.controller.dispose();
    }
    const hidden=fixture(),outputs=[]; hidden.controller.onCapture(value=>outputs.push(value));
    const begin=hidden.controller.startRecording(); hidden.controller.afterRender(); await begin; hidden.document.hidden=true; hidden.document.fire('visibilitychange');
    hidden.advance(600000);
    assert.equal(outputs.length,0); assert(hidden.controller.getState().paused);
    assert.equal(hidden.controller.getState().canPhoto,false);
    hidden.document.hidden=false; hidden.document.fire('visibilitychange'); hidden.controller.afterRender();
    assert.equal(hidden.recorders.length,1); assert.equal(hidden.recorders[0].state,'recording');
    hidden.advance(400);
    assert.equal((await hidden.controller.stopRecording()).durationMs,400);
    assert.equal(outputs.length,1); hidden.controller.dispose();
});

test('start cancellation, unsupported codecs, failures and hanging stop release every resource', async () => {
    const cancel=fixture(),start=cancel.controller.startRecording(); assert.equal(await cancel.controller.stopRecording(),null); await assert.rejects(start,{name:'AbortError'}); assert.equal(cancel.timers.size,0); cancel.controller.dispose();
    for(const kind of ['noRecorder','noStream']) {
        const f=fixture({[kind]:true}); await assert.rejects(f.controller.startRecording(),/Vídeo no disponible/); assert.equal(f.controller.getState().canPhoto,true); f.controller.dispose();
    }
    const timed=fixture(),waiting=timed.controller.startRecording(); timed.advance(5001); await assert.rejects(waiting,/fotograma/); assert.equal(timed.buffers[0].width,1); timed.controller.dispose();
    for(const kind of ['recorderThrows','startThrows','unexpectedAudio']) {
        const f=fixture({[kind]:true}),pending=f.controller.startRecording(); f.controller.afterRender(); await assert.rejects(pending); assert(f.streams.every(row=>row.getTracks().every(track=>track.stopped))); assert.equal(f.timers.size,0); f.controller.dispose();
    }
    const hanging=fixture({hangStop:true}),begun=hanging.controller.startRecording(); hanging.controller.afterRender(); await begun;
    const ended=hanging.controller.stopRecording(); hanging.advance(10001); await assert.rejects(ended,/finalizar/); assert(hanging.streams[0].track.stopped); hanging.controller.dispose();
    const empty=fixture({emptyVideo:true}),started=empty.controller.startRecording(); empty.controller.afterRender(); await started; await assert.rejects(empty.controller.stopRecording(),/vídeo válido/); empty.controller.dispose();
});

test('context callbacks, event cleanup and unsupported XR remain explicit, without media permissions', async () => {
    const f=fixture(); assert.equal(f.source().listenerCount(),2); assert.equal(f.document.listenerCount(),1); assert.equal(f.window.listenerCount(),1);
    f.setContext({xr:true}); f.controller.afterRender(); await assert.rejects(f.controller.capturePhoto(),/Sal de RV/); await assert.rejects(f.controller.startRecording(),/Sal de RV/);
    f.setContext({xr:false}); f.controller.afterRender(); assert.equal(f.controller.getState().canPhoto,true);
    f.source().fire('webglcontextlost',{preventDefault(){}}); assert.equal(f.controller.getState().canPhoto,false); f.source().fire('webglcontextrestored'); assert.equal(f.controller.getState().canPhoto,true);
    const source=f.source(); f.window.fire('pagehide'); assert.equal(source.listenerCount(),0); assert.equal(f.document.listenerCount(),0); assert.equal(f.window.listenerCount(),0); assert.equal(f.controller.getState().phase,'disposed');
    assert.equal(f.window.navigator,undefined,'No hardware media API is accessed.');
});

test('BFCache cancels pending output without leaving a resumed live scene with a disposed controller', async () => {
    const f=fixture({deferBlob:true}),outputs=[];f.controller.onCapture(value=>outputs.push(value));
    const photo=f.controller.capturePhoto();f.controller.afterRender();const epoch=f.controller.getState().epoch;
    f.window.fire('pagehide',{persisted:true});await assert.rejects(photo,{name:'AbortError'});f.encoders[0].callback(new Blob(['stale cached frame'],{type:'image/png'}));
    assert.equal(f.controller.getState().phase,'idle');assert(f.controller.getState().epoch>epoch);assert.equal(outputs.length,0);assert.equal(f.document.listenerCount(),1);assert.equal(f.window.listenerCount(),1);
    const next=f.controller.capturePhoto();f.controller.afterRender();f.encoders[1].callback(new Blob(['resumed frame'],{type:'image/png'}));assert.equal(await (await next).blob.text(),'resumed frame');assert.equal(outputs.length,1);
    f.window.fire('pagehide',{persisted:false});assert.equal(f.controller.getState().phase,'disposed');assert.equal(f.window.listenerCount(),0);
});

test('recording allocation failures release detached canvases and do not leave a preparing job', async () => {
    const f=fixture({no2d:true});await assert.rejects(f.controller.startRecording(),/No se pudo capturar/);assert.equal(f.controller.record,null);assert.equal(f.controller.getState().phase,'idle');assert.equal(f.buffers[0].width,1);assert.equal(f.buffers[0].height,1);assert.equal(f.timers.size,0);f.controller.dispose();
    const timer=fixture();timer.window.setTimeout=()=>{throw Error('Timer cannot be scheduled.');};await assert.rejects(timer.controller.startRecording(),/No se pudo capturar/);assert.equal(timer.controller.record,null);assert.equal(timer.controller.getState().phase,'idle');assert.equal(timer.buffers[0].width,1);assert.equal(timer.streams.length,0);timer.controller.dispose();
});

function tabFixture(options = {}) {
    const f = fixture(options), track = new Target(), requests = [], handles = [];
    const video = {videoWidth:2400,videoHeight:1350,pixel:'hud-and-scene',play:async()=>{},pause(){}};
    const create = f.document.createElement;
    f.document.createElement = tag => tag === 'video' ? video : create(tag);
    track.readyState = 'live';
    track.getSettings = () => ({displaySurface:options.surface || 'browser'});
    track.getCaptureHandle = () => ({handle:options.wrong ? 'other-tab' : handles.at(-1).handle});
    track.stop = () => { track.readyState = 'ended'; };
    const stream = {getVideoTracks:()=>[track],getTracks:()=>[track]};
    const devices = {
        setCaptureHandleConfig:config=>handles.push(config),
        getDisplayMedia:constraints=>{ requests.push(constraints); return options.pick ? options.pick(stream) : Promise.resolve(stream); }
    };
    Object.assign(f.window, {navigator:{mediaDevices:devices},crypto:{randomUUID:()=>'current-tab'},location:{origin:'https://example.org'},top:f.window});
    return {...f,track,requests,handles,video};
}
const nextTurn = () => new Promise(resolve => setImmediate(resolve));

test('manual photo waits for confirmation and renders one larger scene frame before encoding',async()=>{
    let borrowed=0,released=0;
    const f=tabFixture({controller:{drawMonitors(){},graphics:{
        photoSize:()=>({width:7680,height:4320}),
        requestPhotoFrame(limits){
            assert.equal(limits.maxWidth,7680);
            borrowed++;
            return {release(){released++;}};
        }
    }}});
    const c=f.controller;
    const photo=c.capturePhoto('monitors',{manual:true,quality:'eight'});
    assert.equal(c.confirmCapture(),false);
    await nextTurn(); f.advance(120000); c.afterRender();
    assert.equal(c.getState().framing,true);
    assert.deepEqual(c.getState().size,{width:7680,height:4320});
    assert.equal(c.confirmCapture(),true); assert.equal(c.confirmCapture(),false);
    c.afterRender(); assert.equal(borrowed,0);
    f.advance(150); c.afterRender(); assert.equal(borrowed,1); assert.equal(f.buffers.length,0);
    Object.assign(f.source(),{width:7680,height:4320}); c.afterRender();
    const result=await photo;
    assert.equal(result.width,7680); assert.equal(result.height,4320); assert.equal(released,1);
    assert.match(c.getState().message,/7680 × 4320/);
    c.dispose();
});

test('a menus photo preserves the actual tab resolution, even at the 8K setting',async()=>{
    const f=tabFixture(), c=f.controller;
    const photo=c.capturePhoto(true,{manual:true,quality:'eight'});
    await nextTurn(); assert.deepEqual(c.getState().size,{width:2400,height:1350});
    assert(c.confirmCapture()); c.afterRender(); f.advance(201); c.afterRender();
    const result=await photo;
    assert.equal(result.width,2400);assert.equal(result.height,1350);
    c.dispose();
});

test('manual recording waits for the click, then only for the shared tab to clear its controls',async()=>{
    for (const cancel of [false,true]) {
        const f=tabFixture({mime:'video/mp4'}), c=f.controller;
        const start=c.startRecording('hd',true,{},{manual:true});
        await nextTurn(); f.advance(120000); c.afterRender();
        assert(c.getState().framing); assert.equal(f.recorders.length,0);
        assert(c.confirmCapture()); assert(!c.confirmCapture()); c.afterRender();
        assert.equal(f.recorders.length,0); assert.equal(c.getState().recording,false);
        if (cancel) {
            c.cancel(); await assert.rejects(start,{name:'AbortError'});
            f.advance(20000); c.afterRender(); assert.equal(f.recorders.length,0);
            assert.equal(f.track.readyState,'ended'); assert.equal(c.getState().busy,false);
        } else {
            f.advance(150); c.afterRender(); await start;
            assert(c.getState().recording); assert.equal(c.getState().elapsedMs,0);
            f.advance(500); c.afterRender(); await c.stopRecording();
        }
        c.dispose();
    }
});

test('clean mode never requests sharing, tab photos include the whole viewport and end sharing before PNG encoding', async () => {
    const f = tabFixture({deferBlob:true,controller:{getRegion:()=>({x:20,y:5,width:640,height:480})}});
    const clean = f.controller.capturePhoto(); f.controller.afterRender();
    assert.equal(f.requests.length,0); assert.equal(f.encoders[0].pixel,'fresh-rendered-frame');
    f.encoders[0].callback(new Blob(['clean'],{type:'image/png'})); assert.equal((await clean).width,640);
    const photo = f.controller.capturePhoto(true);
    assert.equal(f.requests.length,1); assert.equal(f.requests[0].audio,false);
    assert.equal(f.requests[0].surfaceSwitching,'exclude');
    assert.deepEqual(f.handles[0].permittedOrigins,['https://example.org']);
    f.controller.afterRender(); await nextTurn();
    f.controller.afterRender();
    assert.equal(f.track.readyState,'ended'); assert.equal(f.video.srcObject,null);
    assert.equal(f.encoders[1].pixel,'hud-and-scene'); assert.equal(f.track.listenerCount(),0);
    assert.equal(f.handles.at(-1).handle,'');
    f.encoders[1].callback(new Blob(['tab'],{type:'image/png'}));
    assert.equal((await photo).width,2400); assert.equal(f.timers.size,0);
    f.controller.dispose();
});

test('tab video keeps the HD cap, excludes audio and finalizes when browser sharing ends',async()=>{
    const f=tabFixture({mime:'video/mp4'}), results=[];
    f.controller.onCapture(result=>results.push(result));
    const start=f.controller.startRecording('hd',true);
    f.advance(6000); f.controller.afterRender(); assert.equal(f.buffers.length,0);
    await nextTurn(); f.controller.afterRender(); const info=await start;
    assert.deepEqual([info.width,info.height],[1920,1080]); assert.equal(f.buffers[0].pixel,'hud-and-scene');
    assert.equal(f.controller.getState().canPhoto,false); assert.equal(f.streams[0].getAudioTracks().length,0);
    f.track.fire('ended');
    assert.equal(results.length,1); assert.equal(results[0].mimeType,'video/mp4');
    assert.equal(f.controller.getState().busy,false); assert.equal(f.track.listenerCount(),0);
    assert.equal(f.video.srcObject,null); assert.equal(f.timers.size,0); f.controller.dispose();
});

test('element capture isolates only the current full scene and releases it on success or rejection',async()=>{
    for(const result of ['isolated','unsupported','partial','denied','cancel']){
        const f=tabFixture(), classes=new Set(), restricted=[];
        f.document.documentElement={};
        f.document.body={classList:{add:key=>classes.add(key),remove:key=>classes.delete(key)},
            getBoundingClientRect:()=>({x:0,y:0,width:900,height:result==='partial'?500:700})};
        Object.assign(f.window,{innerWidth:900,innerHeight:700,RestrictionTarget:{fromElement:async el=>el}});
        let release;
        if(result!=='unsupported') f.track.restrictTo=async target=>{
            restricted.push(target);
            if(result==='denied') throw Error('unsupported target');
            if(result==='cancel') await new Promise(resolve=>{release=resolve;});
        };
        const start=f.controller.startRecording('hd',true);
        await nextTurn();
        if(result==='cancel'){
            f.controller.cancel();release();await assert.rejects(start,{name:'AbortError'});await nextTurn();
        }else{
            f.controller.afterRender();await start;
            assert.equal(f.controller.getState().isolatedTab,result==='isolated');
            assert.equal(classes.has('scene-capture-surface'),result==='isolated');
            await f.controller.stopRecording();
        }
        assert.deepEqual(restricted,['unsupported','partial'].includes(result)?[]:[f.document.body]);
        assert.equal(classes.size,0);assert.equal(f.track.readyState,'ended');f.controller.dispose();
    }
});

test('native menu layers show in the same recording only after hiding the stop button',async()=>{
    const f=tabFixture(), calls=[], pending=[];
    let menu=false, notify, disconnected=false;
    const surface=f.document.body={classList:{add(){},remove(){}},
        getBoundingClientRect:()=>({x:0,y:0,width:800,height:600})};
    f.document.documentElement={};
    f.document.querySelector=()=>menu;
    Object.assign(f.window,{innerWidth:800,innerHeight:600,RestrictionTarget:{fromElement:async el=>el},
        requestAnimationFrame:callback=>pending.push(callback),
        MutationObserver:class {constructor(fn){notify=fn;}observe(){}disconnect(){disconnected=true;}}});
    f.track.restrictTo=async target=>calls.push(target);
    const start=f.controller.startRecording('hd',true);
    await nextTurn();f.controller.afterRender();await start;
    menu=true;notify();
    assert.equal(f.controller.getState().isolatedTab,false);
    pending.shift()();assert.deepEqual(calls,[surface]);
    pending.shift()();await nextTurn();
    assert.deepEqual(calls,[surface,null]);
    menu=false;f.document.fire('toggle');await nextTurn();
    assert.deepEqual(calls,[surface,null,surface]);
    assert.equal(f.controller.getState().isolatedTab,true);
    menu=true;notify();menu=false;notify();
    pending.shift()();pending.shift()();await nextTurn();
    assert.deepEqual(calls,[surface,null,surface,null,surface]);
    assert.equal(f.controller.getState().isolatedTab,true);
    assert.equal(f.recorders.length,1);
    await f.controller.stopRecording(); assert(disconnected);f.controller.dispose();
    assert.equal(f.document.listenerCount(),0);
});

test('never saves a different tab, a window, a declined picker or an unverified source',async()=>{
    for (const options of [{wrong:true},{surface:'window'},{pick:()=>Promise.reject(new Error('sensitive title'))}]) {
        const f=tabFixture(options);
        await assert.rejects(f.controller.capturePhoto(true),/pestaña/);
        assert.equal(f.buffers.length,0); assert.equal(f.timers.size,0);
        if (!options.pick) assert.equal(f.track.readyState,'ended');
        assert.equal(f.handles.at(-1).handle,''); f.controller.dispose();
    }
    const f=fixture(); assert.equal(f.controller.getState().canIncludeMenus,false);
    await assert.rejects(f.controller.startRecording('hd',true),/compartir la pestaña/); assert.equal(f.buffers.length,0);
    f.controller.dispose();
});

test('cancelling the picker, leaving the scene and cancelling a shot cannot leak a stream or save a stale frame',async()=>{
    let accept;
    const f=tabFixture({pick:stream=>new Promise(resolve=>{accept=()=>resolve(stream);})});
    const start=f.controller.startRecording('hd',true);
    await f.controller.stopRecording(); await assert.rejects(start,{name:'AbortError'}); accept(); await nextTurn();
    assert.equal(f.track.readyState,'ended'); assert.equal(f.timers.size,0); assert.equal(f.buffers.length,0);
    f.controller.dispose();
    for (const cause of ['change','hidden','discard','switch']) {
        const g=tabFixture(); const photo=g.controller.capturePhoto(true); await nextTurn();
        if (cause==='change') {g.setContext({identity:'other-project'});g.controller.afterRender();}
        if (cause==='hidden') {g.document.hidden=true;g.document.fire('visibilitychange');}
        if (cause==='discard') g.controller.cancel();
        if (cause==='switch') g.track.fire('capturehandlechange');
        await assert.rejects(photo); assert.equal(g.track.readyState,'ended'); assert.equal(g.encoders.length,0);
        assert.equal(g.timers.size,0); g.controller.dispose();
    }
});

test('a captured frame has a separate encoding deadline and a late PNG cannot escape cancellation',async()=>{
    const f=fixture({deferBlob:true}), photo=f.controller.capturePhoto();
    f.controller.afterRender(); f.advance(8500);
    assert(f.controller.getState().photoPending);
    f.encoders[0].callback(new Blob(['delayed'],{type:'image/png'}));
    assert.equal(await (await photo).blob.text(),'delayed'); assert.equal(f.timers.size,0);
    const second=f.controller.capturePhoto(); f.controller.afterRender(); f.advance(30001);
    await assert.rejects(second,/guardar el PNG/);
    f.encoders[1].callback(new Blob(['ignored'],{type:'image/png'}));
    assert.equal(f.controller.getState().lastCapture.bytes,7); f.controller.dispose();
});

test('the PNG worker releases its URL and bitmap on cancellation and falls back when unavailable',async()=>{
    for (const mode of ['cancel','fail','success']) {
        const f=fixture(), resources=[];
        f.window.URL={createObjectURL:()=> 'blob:encoder',revokeObjectURL:url=>resources.push(url)};
        f.window.OffscreenCanvas=class { convertToBlob(){} };
        f.window.createImageBitmap=async()=>({close:()=>resources.push('bitmap')});
        f.window.Worker=class {
            terminate(){ resources.push('worker'); }
            postMessage(){this.onmessage({data:mode==='success'?new Blob(['worker'],{type:'image/png'}):null});}
        };
        const photo=f.controller.capturePhoto(); f.controller.afterRender();
        if (mode==='cancel') {f.controller.cancel(); await assert.rejects(photo,{name:'AbortError'});}
        else assert.equal(await (await photo).blob.text(),mode==='success'?'worker':'fresh-rendered-frame');
        await nextTurn(); assert.deepEqual(resources,mode==='cancel'?['worker','blob:encoder','bitmap']:['worker','blob:encoder']);
        assert.equal(f.timers.size,0); f.controller.dispose();
    }
});

test('a declared renderer handoff pauses a single recorder, skips the gallery and excludes its duration', async () => {
    const f=fixture({mime:'video/mp4'});
    const results=[]; f.controller.onCapture(result=>results.push(result));
    const start=f.controller.startRecording(); f.controller.afterRender(); await start;
    f.advance(400); f.recorders[0].emit(new Blob(['hall'],{type:'video/mp4'}));
    const old=f.source(); f.setContext({transition:true}); f.removeSource(); f.controller.afterRender();
    assert.equal(old.listenerCount(),0); assert.equal(f.recorders[0].state,'paused');
    f.advance(9000); f.controller.afterRender();
    assert.equal(f.controller.getState().elapsedMs,400); assert.equal(f.buffers[0].draws.length,1);
    f.replaceSource(); f.source().pixel='warehouse'; f.setContext({transition:false});
    f.controller.afterRender(); assert.equal(f.recorders.length,1); assert.equal(f.recorders[0].state,'recording');
    assert.equal(f.buffers[0].pixel,'warehouse'); f.advance(1500);
    const result=await f.controller.stopRecording();
    assert.equal(result.durationMs,1900); assert.equal(results.length,1); assert.equal(f.timers.size,0);
    assert.equal(await result.blob.text(),'hallvideo-frame'); f.controller.dispose();
});

test('missing native pause keeps a single encoder on the last frame during handoff',async()=>{
    const f=fixture(), start=f.controller.startRecording();
    f.controller.afterRender(); await start;
    f.recorders[0].pause=()=>{throw Error('unsupported');};
    f.setContext({transition:true}); f.removeSource(); f.controller.afterRender();
    f.advance(150000);
    assert(f.controller.getState().recording); assert.equal(f.buffers[0].draws.length,1);
    f.replaceSource(); f.source().pixel='angel'; f.setContext({transition:false}); f.controller.afterRender();
    assert.equal(f.buffers[0].pixel,'angel'); assert.equal(f.recorders.length,1);
    assert.equal((await f.controller.stopRecording()).durationMs,150000); f.controller.dispose();
});

test('a parked tab capture can save from the gallery, waits without a timeout and never follows another account', async () => {
    for (const end of ['stop','long','account']) {
        const f=tabFixture({mime:'video/mp4'}), results=[];
        f.controller.onCapture(result=>results.push(result));
        const start=f.controller.startRecording('hd',true); await nextTurn(); f.controller.afterRender(); await start;
        f.advance(420); f.setContext({transition:true}); f.removeSource(); f.controller.afterRender();
        if (end==='stop') await f.controller.stopRecording();
        if (end==='long') {
            f.advance(3600000);
            assert(f.controller.getState().recording); assert.equal(results.length,0);
            assert.equal((await f.controller.stopRecording()).durationMs,420);
        }
        if (end==='account') { f.setContext({identity:'different-user'}); f.controller.afterRender(); }
        assert.equal(results.length,end==='account'?0:1); assert.equal(f.controller.getState().busy,false);
        assert.equal(f.track.readyState,'ended'); assert.equal(f.timers.size,0); f.controller.dispose();
    }
});

test('monitor mode draws on the clean frame only and bypasses monitor overlays for a cloud renderer', async () => {
    let closes=0; const draws=[];
    const f=tabFixture({controller:{closeCamera:()=>closes++,drawMonitors:(ctx,video,frame)=>draws.push({video,frame})}});
    const start=f.controller.startRecording('hd','monitors'); await nextTurn(); f.controller.afterRender(); await start;
    assert.equal(closes,1); assert.equal(draws.length,1); assert.equal(draws[0].video,f.video);
    assert.equal(f.controller.getState().monitors,true); assert.equal(f.controller.getState().withMenus,false);
    assert.equal(f.buffers[0].pixel,'fresh-rendered-frame');
    const cloud=new f.Canvas(900,600); cloud.pixel='point-cloud'; f.advance(50); f.controller.afterRender(cloud);
    assert.equal(f.buffers[0].pixel,'point-cloud'); assert.equal(draws.length,1);
    await f.controller.stopRecording(); assert.equal(f.track.readyState,'ended'); f.controller.dispose();
});

test('room changes preserve only a running recording in the same project and generation',async()=>{
    const f=fixture(), results=[];
    f.controller.onCapture(result=>results.push(result));
    f.setContext({videoScope:'alice/project-a/1',identity:'alice/project-a/hall/1'});
    const start=f.controller.startRecording(); f.controller.afterRender(); await start;
    f.setContext({transition:true}); f.controller.afterRender(); f.advance(6000);
    f.setContext({identity:'alice/project-a/gallery/1',transition:false}); f.controller.afterRender();
    assert(f.controller.getState().recording);
    f.setContext({identity:'alice/project-b/gallery/2',videoScope:'alice/project-b/2'}); f.controller.afterRender();
    assert.equal(f.controller.getState().busy,false); assert.equal(results.length,0);
    const photo=f.controller.capturePhoto();
    f.setContext({identity:'alice/project-b/hall/2'}); f.controller.afterRender();
    await assert.rejects(photo,{name:'AbortError'}); f.controller.dispose();
});

test('explicit sound refuses a silent tab and will not record an unrelated microphone', async()=>{
    const f=tabFixture();
    await assert.rejects(f.controller.startRecording('hd',true,{tabSound:true}),/Compartir audio/);
    assert.equal(f.requests[0].audio.echoCancellation,false);
    assert.equal(f.requests[0].audio.restrictOwnAudio,false);
    assert.equal(f.track.readyState,'ended');
    assert.equal(f.controller.getState().busy,false);
    assert.equal(f.recorders.length,0);
    f.controller.dispose();
});

test('expanded presentation fills the clean recording with the original aspect and ends without stale pixels',async()=>{
    let presentation={readyState:4,videoWidth:1600,videoHeight:1200,pixel:'remote'};
    const f=fixture({controller:{presentation:()=>presentation}});
    const start=f.controller.startRecording('hd');
    f.controller.afterRender();await start;
    assert.deepEqual(f.buffers[0].draws[0],{pixel:'remote',args:[240,0,1440,1080]});
    presentation=null; f.advance(60); f.controller.afterRender();
    assert.equal(f.buffers[0].pixel,'fresh-rendered-frame');
    await f.controller.stopRecording();f.controller.dispose();
});

test('only a successful eye copy starts XR video and leaving the headset saves it',async()=>{
    const f=fixture({controller:{xrMirror:true}});
    f.setContext({xr:true});
    await assert.rejects(f.controller.startRecording('hd',true),/visor/);
    const start=f.controller.startRecording('hd');
    f.controller.afterRender();
    assert.equal(f.recorders.length,0);
    f.controller.afterRender(undefined,true);await start;
    assert.equal(f.controller.getState().recording,true);
    f.setContext({xr:false});f.controller.setContext(f.context());f.controller.afterRender();
    assert.equal(f.controller.getState().recording,false);
    assert.equal(f.controller.getState().lastCapture.kind,'video');
    f.controller.dispose();
});

test('XR capture shows just confirm and back, then uses the next mirror frame',async()=>{
    const {captureActions}=await import('../XRCapture.js');
    for (const kind of ['photo','video']) {
        const f=fixture({controller:{xrMirror:true}}), c=f.controller;
        f.setContext({xr:true});c.setContext(f.context());
        let closed=0;
        const menu={ctx:{vrMode:true,sceneCapture:c},close(){closed++;}};
        const press=id=>captureActions(menu).find(row=>row[0]==='xr-'+id)[2]();
        press(kind);assert.deepEqual(captureActions(menu).map(row=>row[0]),['xr-confirm','xr-cancel']);
        f.advance(15000);c.afterRender(undefined,true);
        assert(!c.getState().busy);assert.equal(closed,0);
        const action=press('confirm');
        assert.equal(closed,1);assert.equal(c.getState().countdown,undefined);
        c.afterRender();
        assert.equal(f.recorders.length,0);
        assert(f.buffers.every(canvas=>canvas.draws.length===0));
        assert.equal(c.getState().lastCapture,null);
        c.afterRender(undefined,true);await action;
        if(kind==='video') {assert(c.getState().recording);await press('video');}
        assert.equal(c.getState().lastCapture.kind,kind);
        c.dispose();
    }
});

test('cancelling between a requested photo frame and render releases the pixel budget',async()=>{
    let released=0;
    const f=fixture({controller:{graphics:{requestPhotoFrame:()=>({release:()=>released++})}}});
    const c=f.controller, pending=c.capturePhoto(false,{manual:true,quality:'uhd'});
    assert(c.confirmCapture()); c.afterRender(); c.cancel();
    await assert.rejects(pending,{name:'AbortError'});
    assert.equal(released,1);assert.equal(f.buffers.length,0);
    c.dispose();
});

test('a local monitor previews before confirmation and releases on stop, cancel or invalid video',async()=>{
    for (const outcome of ['stop','cancel','invalid']) {
        const target={},file={};
        let plays=0, releases=0;
        const video=Object.assign(new Target(),{videoWidth:256,videoHeight:144,src:'blob:local',
            play:async()=>{plays++; if(outcome==='invalid')throw Error('unsupported');},
            pause(){this.paused=true;}});
        const monitorView=()=>({recordingClip(selected,source){
            assert.equal(selected,target);assert.equal(source,file);
            return {video,release:()=>releases++};
        }});
        const f=fixture({controller:{monitorView}}), c=f.controller;
        const pending=c.startRecording('hd',false,{},{manual:true,clip:{target,file}});
        if(outcome==='invalid') await assert.rejects(pending,/MP4/);
        else {
            await nextTurn();
            assert(c.getState().localMonitor && c.getState().framing);
            assert(video.paused && video.currentTime===0 && plays===1);
            if(outcome==='cancel'){
                c.cancel();await assert.rejects(pending,{name:'AbortError'});
            }else{
                assert(c.confirmCapture());c.afterRender();await pending;
                assert.equal(plays,2);await c.stopRecording();
            }
        }
        assert(!c.getState().busy);assert.equal(releases,1);
        assert.equal(video.listenerCount(),0);
        c.dispose();
    }
});

test('direct controls without tab sharing capture the first frame after confirmation',async()=>{
    for(const kind of ['video','photo']){
        const f=fixture(),c=f.controller;
        const pending=kind==='video'?c.startRecording('hd',false,{},{manual:true}):c.capturePhoto(false,{manual:true});
        f.advance(120000); c.afterRender(); assert.equal(f.buffers.length,0);
        assert(c.confirmCapture());assert(!c.confirmCapture());c.afterRender();await pending;
        if(kind==='video') {
            assert.equal(c.getState().elapsedMs,0);
            assert(c.getState().recording);await c.stopRecording();
        }
        assert.equal(c.getState().lastCapture.kind,kind);c.dispose();
    }
});

test('joining a meeting saves a standalone recording before any conference frames',async()=>{
    let meeting;
    const f=fixture({controller:{meetingId:()=>meeting}});
    const start=f.controller.startRecording(); f.controller.afterRender(); await start;
    meeting='meeting';
    f.controller.afterRender();
    assert.equal(f.controller.getState().recording,false);
    assert.equal(f.controller.getState().lastCapture.kind,'video');
    assert.equal(f.buffers[0].draws.length,1);
    f.controller.dispose();
});
