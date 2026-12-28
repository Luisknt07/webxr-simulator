import {ReplayTrack} from './SceneReplay.js';
import RecordingBuffer from './RecordingBuffer.js';
import CaptureAudio from './CaptureAudio.js';
import {seekableMP4} from './SeekableMP4.js';
import TabCapture, {canCaptureTab} from './TabCapture.js';

/* Clean captures use the main render before auxiliary compositing. A user
 * gesture can instead supply the whole tab to the same local encoders. */
const recordingFormat = type => /^video\/mp4/i.test(type) ? 'MP4' : /^video\/webm/i.test(type) ? 'WebM' : '';
const finite = (value, fallback) => Number.isFinite(Number(value)) ? Number(value) : fallback;
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const abortError = message => { const error = new Error(message || 'Captura cancelada.'); error.name = 'AbortError'; return error; };
const safeMessage = error => error && error.name === 'SecurityError'
    ? 'La vista contiene recursos que el navegador no permite capturar.'
    : 'No se pudo capturar la vista. Prueba otra vez o utiliza un navegador compatible.';
const deferred = () => { let resolve, reject; const promise = new Promise((yes, no) => { resolve = yes; reject = no; }); promise.catch(() => {}); return {promise, resolve, reject}; };

export function normalizeCaptureRegion(canvas, region) {
    const width = Math.floor(finite(canvas && canvas.width, 0)), height = Math.floor(finite(canvas && canvas.height, 0));
    if (width < 1 || height < 1) throw new Error('El escenario todavía no tiene un fotograma disponible.');
    if (!region) return {x:0, y:0, width, height};
    const values = ['x', 'y', 'width', 'height'].map(key => Number(region[key]));
    if (!values.every(Number.isFinite)) throw new Error('La región de captura no es válida.');
    const x = clamp(Math.floor(values[0]), 0, width - 1), y = clamp(Math.floor(values[1]), 0, height - 1);
    const w = Math.min(Math.floor(values[2]), width - x), h = Math.min(Math.floor(values[3]), height - y);
    if (w < 1 || h < 1 || values[0] < 0 || values[1] < 0) throw new Error('La región de captura no es válida.');
    return {x, y, width:w, height:h};
}

const photoProfiles = {
    hd:{maxWidth:1920,maxHeight:1920,maxPixels:2073600},
    uhd:{maxWidth:3840,maxHeight:3840,maxPixels:11059200},
    eight:{maxWidth:7680,maxHeight:7680,maxPixels:33177600}
};
const videoLimits = quality => quality === 'hd' ? photoProfiles.hd : {};

export function fitCaptureSize(width, height, options = {}) {
    width = finite(width, 0); height = finite(height, 0);
    if (width < 1 || height < 1) throw new Error('La vista de captura está vacía.');
    const maxWidth = clamp(finite(options.maxWidth, 3840), 2, options.photo ? 7680 : 4096);
    const maxHeight = clamp(finite(options.maxHeight, 3840), 2, options.photo ? 7680 : 4096);
    const maxPixels = clamp(finite(options.maxPixels, 8294400), 4, options.photo ? 33177600 : 16777216);
    const scale = Math.min(1, maxWidth / width, maxHeight / height, Math.sqrt(maxPixels / (width * height)));
    let w = Math.max(1, Math.floor(width * scale)), h = Math.max(1, Math.floor(height * scale));
    if (options.even) { w -= w % 2; h -= h % 2; if (w < 2 || h < 2) throw new Error('La vista es demasiado pequeña para grabar.'); }
    return {width:w, height:h};
}

export function fitFrame(sourceWidth, sourceHeight, width, height) {
    const scale = Math.min(width / sourceWidth, height / sourceHeight), w = sourceWidth * scale, h = sourceHeight * scale;
    return {x:(width - w) / 2, y:(height - h) / 2, width:w, height:h};
}

function recordingTypes(Recorder, size, audio = false) {
    if (!Recorder) return [];
    if (typeof Recorder.isTypeSupported !== 'function') return [''];
    // H.264 High Profile at up to 30 fps. Round each axis to full 16px
    // macroblocks, including portrait and non-standard viewport sizes.
    const blocks = size ? Math.ceil(size.width / 16) * Math.ceil(size.height / 16) : 0;
    const level = blocks <= 8192 ? '28' : blocks <= 22080 ? '32' : '33';
    const types = ['video/mp4;codecs=avc1', 'video/mp4', 'video/webm;codecs=vp8', 'video/webm;codecs=vp9', 'video/webm'];
    if (blocks <= 36864) types.unshift('video/mp4;codecs=avc1.6400' + level);
    const candidates = audio ? [
        ...types.filter(t=>t.includes('avc1')).map(t=>t+',mp4a.40.2'),
        'video/mp4', 'video/webm;codecs=vp8,opus', 'video/webm;codecs=vp9,opus', 'video/webm'
    ] : types;
    return candidates.filter(type => {
        try { return Recorder.isTypeSupported(type); } catch (_) { return false; }
    });
}

export function chooseRecordingMime(Recorder, size) {
    return recordingTypes(Recorder, size)[0] ?? null;
}

function startRecorder(Recorder, stream, size, videoBitsPerSecond) {
    // A reported codec can still fail during allocation on a particular GPU.
    const audio = !!stream.getAudioTracks?.().length;
    for (const mimeType of recordingTypes(Recorder, size, audio)) {
        let recorder;
        try {
            recorder = new Recorder(stream, {videoBitsPerSecond, ...(mimeType ? {mimeType} : {}), ...(audio ? {audioBitsPerSecond:160000} : {})});
            recorder.start(1000);
            return recorder;
        } catch (error) {
            if (recorder && recorder.state !== 'inactive') recorder.stop();
            if (error.name === 'SecurityError') throw error;
        }
    }
    throw new Error('No hay un codificador disponible.');
}

export function captureFilename(label, kind, mimeType, date = new Date()) {
    const clean = String(label || 'escenario').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-zA-Z0-9_-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 64) || 'escenario';
    const stamp = date.toISOString().slice(0, 19).replace(/[-:]/g, '').replace('T', '-');
    const extension = kind === 'photo' ? 'png' : /^video\/mp4(?:;|$)/i.test(mimeType || '') ? 'mp4' : 'webm';
    return 'smarttwin-' + clean + '-' + stamp + '.' + extension;
}

// Chromium can defer canvas.toBlob until the page is idle. A continuously
// rendered 3D scene may not have an idle slot for several seconds. Only the
// detached snapshot is sent to this short-lived, local PNG encoder.
async function encodeInWorker({data:frame}) {
    try {
        const canvas = new OffscreenCanvas(frame.width, frame.height);
        canvas.getContext('2d', {alpha:false}).drawImage(frame,0,0);
        frame.close();
        self.postMessage(await canvas.convertToBlob({type:'image/png'}));
    } catch (_) { self.postMessage(null); }
}

function encodePhoto(win, job, done) {
    const fallback = () => {
        if (!job.canvas) return;
        try { job.canvas.toBlob(done, 'image/png'); } catch (_) { done(null); }
    };
    if (!win.Worker || !win.createImageBitmap || !win.OffscreenCanvas?.prototype.convertToBlob) return fallback();
    let url, worker;
    const close = job.closeEncoder = () => {
        job.closeEncoder = null;
        worker?.terminate();
        if (url) win.URL.revokeObjectURL(url);
    };
    const finish = blob => {
        if (!job.closeEncoder) return;
        close();
        if (blob) done(blob);
        else fallback();
    };
    try {
        const script = new win.Blob(['self.onmessage = ', encodeInWorker.toString()], {type:'text/javascript'});
        url = win.URL.createObjectURL(script);
        worker = new win.Worker(url);
        worker.onmessage = event => finish(event.data);
        worker.onerror = event => { event.preventDefault(); finish(null); };
        win.createImageBitmap(job.canvas).then(frame => {
            if (!job.closeEncoder) { frame.close(); return; }
            try { worker.postMessage(frame, [frame]); }
            catch (_) { frame.close(); finish(null); }
        }, () => finish(null));
    } catch (_) { finish(null); }
}

export default class SceneCaptureController {
    constructor(options = {}) {
        this.options = options;
        this.document = options.document || (typeof document !== 'undefined' ? document : null);
        this.window = options.window || (this.document && this.document.defaultView) || (typeof window !== 'undefined' ? window : {});
        this.now = options.now || (() => this.window.performance && this.window.performance.now ? this.window.performance.now() : Date.now());
        this.schedule = (fn, ms) => this.window.setTimeout ? this.window.setTimeout(fn, ms) : setTimeout(fn, ms);
        this.unschedule = id => this.window.clearTimeout ? this.window.clearTimeout(id) : clearTimeout(id);
        this.Recorder = options.MediaRecorder || this.window.MediaRecorder;
        this.preferredMime = chooseRecordingMime(this.Recorder);
        this.Blob = options.Blob || this.window.Blob || (typeof Blob !== 'undefined' ? Blob : null);
        this.listeners = new Set(); this.captureListeners = new Set();
        this.context = {active:true, xr:false, identity:''}; this.contextKey = null; this.epoch = 0;
        this.phase = 'idle'; this.message = ''; this.lastCapture = null; this.disposed = false;
        this.photo = null; this.record = null; this.source = null; this.sourceLost = false; this.lastEmit = 0;
        this.fps = clamp(finite(options.fps, 30), 1, 30);
        this.startTimeoutMs = clamp(finite(options.startTimeoutMs, 5000), 100, 15000);
        this.onLost = event => { if (event && event.preventDefault) event.preventDefault(); this.sourceLost = true; this._abort('La vista 3D se ha interrumpido. Espera a que se recupere.', false); };
        this.onRestored = () => { this.sourceLost = false; this.message = 'Vista recuperada. Puedes iniciar una nueva captura.'; this._emit(); };
        this.onVisibility = () => {
            if (!this.document || !this.document.hidden) return;
            this._syncContext();
            if (this.photo) this._cancelPhoto(abortError('La captura se canceló al ocultar la página.'));
            if (this.record && !this.record.stopping) {
                if (!this.record.started) this.cancel('Grabación cancelada: la página está oculta.');
                else if (this.record.pausedAt == null) this._pauseScene(this.record);
            }
        };
        // BrowserHost keeps its world alive in BFCache. Revoke captures while
        // cached, then allow a new explicit capture when that world resumes.
        this.onPageHide = event => {if (event && event.persisted) this.cancel('Captura cancelada al salir del escenario.'); else this.dispose();};
        if (this.document && this.document.addEventListener) this.document.addEventListener('visibilitychange', this.onVisibility);
        if (this.window.addEventListener) this.window.addEventListener('pagehide', this.onPageHide);
        this._syncContext();
    }

    _readContext() {
        let value = this.context;
        try { if (this.options.getContext) value = this.options.getContext() || {}; } catch (_) { value = {active:false}; }
        return {active:value.active !== false, xr:!!value.xr, transition:!!value.transition, videoScope:value.videoScope || '', identity:String(value.identity || '')};
    }

    _syncContext() {
        if (this.disposed) return;
        const value = this._readContext(), key = JSON.stringify([value.identity, value.active, value.xr, value.videoScope]);
        if (this.contextKey !== key) {
            const previous = this.contextKey, prior = this.context;
            this.context = value; this.contextKey = key;
            // A room change can keep an already running video in the same
            // authenticated project. Photos and pending requests stay room-bound.
            if (this.options.xrMirror && prior.xr !== value.xr && previous !== null &&
                prior.identity === value.identity && prior.videoScope === value.videoScope && value.active && prior.active) {
                if (this.record && !this.record.stopping) this.stopRecording();
                if (this.photo) this._cancelPhoto(abortError('La vista de RV cambió.'));
            } else if (this._sameVideoScope(this.record, value) && value.active && (!value.xr || this.options.xrMirror)) {
                if (this.photo) this._cancelPhoto(abortError('La sala cambió durante la foto.'));
                this.record.identity = value.identity;
            } else if (previous !== null) this._abort(value.xr ? 'Sal de RV para capturar la vista de escritorio.' : !value.active ? 'Abre un escenario para capturar su vista.' : 'El escenario cambió. Inicia una nueva captura.', true);
        }
        // A handoff must be announced before replacing a renderer. A different
        // user, project, lost context or an unannounced canvas still aborts.
        this.context = value;
        if (this.record && !this.record.stopping && this.record.meeting !== this.options.meetingId?.()) {
            // A standalone microphone must never carry into a moderated meeting.
            if (!this.record.started) this.cancel('La sala cambió antes de iniciar.');
            else {
                this.record.meeting = this.options.meetingId?.();
                this.stopRecording();
            }
        }
        if (value.transition) {
            if (this.photo) this._cancelPhoto(abortError('La vista cambió durante la foto.'));
            if (this.record && !this.record.started) this._failRecord(this.record, abortError('La grabación aún no había empezado.'));
            if (this.record?.started && !this.record.stopping && this.record.pausedAt == null) this._pauseScene(this.record);
        }
        let source = null; try { source = this.options.getCanvas ? this.options.getCanvas() : this.options.canvas; } catch (_) {}
        if (source !== this.source) {
            if (this.record?.pausedAt != null) this.record.source = source;
            else if (this.source && (this.photo || this.record)) this._abort('La vista cambió. Inicia una nueva captura.', true);
            if (this.source && this.source.removeEventListener) { this.source.removeEventListener('webglcontextlost', this.onLost); this.source.removeEventListener('webglcontextrestored', this.onRestored); }
            this.source = source || null; this.sourceLost = false;
            if (this.source && this.source.addEventListener) { this.source.addEventListener('webglcontextlost', this.onLost); this.source.addEventListener('webglcontextrestored', this.onRestored); }
        }
    }

    setContext(context) { if (this.disposed) return; if (!this.options.getContext) this.context = Object.assign({}, this.context, context); this._syncContext(); this._emit(); }
    _reason() {
        const context = this._readContext();
        if (this.disposed) return 'La captura está cerrada.';
        if (context.xr && !this.options.xrMirror) return 'Sal de RV para capturar la vista de escritorio.';
        if (!context.active) return 'Abre un escenario para capturar su vista.';
        if (this.document && this.document.hidden) return 'Vuelve a esta página para capturar.';
        if (context.transition) return 'Cambio de escenario en curso.';
        if (this.sourceLost) return 'La vista 3D se está recuperando.';
        if (!this.source || this.source.width < 1 || this.source.height < 1) return 'Espera a que el escenario termine de cargar.';
        if (!this.document || !this.document.createElement || !this.Blob) return 'Este navegador no permite guardar capturas.';
        return '';
    }
    _recordReason() {
        const reason = this._reason(); if (reason) return reason;
        if (!this.Recorder || !this.source || typeof this.source.captureStream !== 'function' || this.preferredMime === null) return 'Vídeo no disponible en este navegador. Puedes guardar una foto.';
        return '';
    }
    _sameVideoScope(job, context) {
        return job?.started && job.videoScope && job.videoScope === context.videoScope;
    }
    _isCurrent(job) {
        if (this.disposed || job.epoch !== this.epoch || job.source !== this.source) return false;
        try { if ((this.options.getCanvas ? this.options.getCanvas() : this.options.canvas) !== job.source) return false; } catch (_) { return false; }
        const context = this._readContext();
        return context.active && (!context.xr || this.options.xrMirror) && !this.sourceLost &&
            (context.identity === job.identity || this._sameVideoScope(job, context));
    }
    // The phone owns this screenshot/recording. Never create a canvas file
    // here: it cannot contain a cross-origin web player or the page controls.
    pauseMonitor() { this.options.monitorSurface?.()?.pauseMonitor?.(); }
    monitorTarget() {
        return this.options.monitorView?.()?.recordingTarget?.() || null;
    }
    prepareDeviceScreen() {
        this._syncContext();
        const state = this.getState();
        if (state.busy || !state.canPrepareScreen || state.blockedReason) {
            throw Error(state.blockedReason || 'Cierra la captura actual para preparar la pantalla.');
        }
        this.options.closeCamera();
    }
    getState() {
        const pending = this.photo || this.record;
        const framing = !!pending?.launch;
        const record = this.record, blockedReason = this._reason(), recordingReason = this._recordReason();
        return {framing, localMonitor:!!record?.clip, linked:!!record?.replay,
            captureKind:this.photo?'photo':this.record?'video':null,
            size:framing ? this._plannedSize(pending) : null,
            phase:this.phase, busy:!!(this.photo || record), photoPending:!!this.photo, recording:!!(record && record.started && !record.stopping), preparing:!!(record && !record.started),
            transition:this.context.transition, elapsedMs:record?.started ? Math.max(0, (record.pausedAt ?? this.now()) - record.startedAt) : 0,
            inRoom:!!this.options.roomMedia?.(), xr:this.context.xr,
            canNarrate:!!this.window.navigator?.mediaDevices?.getUserMedia,
            audio:!!record?.audio, signal:record?.audio?.signal() || false,
            canPrepareScreen:!this.context.xr && typeof this.options.closeCamera === 'function',
            canIncludeMenus:!this.context.xr && canCaptureTab(this.window), withMenus:!!(this.photo?.tab || record?.tab) && !(this.photo?.monitors || record?.monitors),
            isolatedTab:!!pending?.tab?.isolated,
            monitors:!!(this.photo?.monitors || record?.monitors), canComposite:!!this.options.drawMonitors,
            canPhoto:!blockedReason && !this.photo && !record?.tab && this.phase !== 'stopping',
            canRecord:!recordingReason && !record && !this.photo,
            blockedReason, recordingReason, message:this.message, epoch:this.epoch, bytes:record?.buffer?.size || 0, paused:record?.pausedAt != null,
            recordingFormat:recordingFormat(record?.recorder?.mimeType || this.preferredMime),
            lastCapture:this.lastCapture ? Object.assign({}, this.lastCapture) : null};
    }
    subscribe(callback) { if (!this.disposed) this.listeners.add(callback); callback(this.getState()); return () => this.listeners.delete(callback); }
    onCapture(callback) { if (!this.disposed) this.captureListeners.add(callback); return () => this.captureListeners.delete(callback); }
    _emit() { const state = this.getState(); for (const callback of this.listeners) { try { callback(state); } catch (_) {} } }
    _newCanvas(size) {
        const canvas = this.document.createElement('canvas'); canvas.width = size.width; canvas.height = size.height;
        let context;
        try {context = canvas.getContext('2d', {alpha:false}); if (!context) throw new Error('Captura 2D no disponible.');}
        catch (error) {canvas.width = canvas.height = 1; throw error;}
        context.imageSmoothingEnabled = true; context.imageSmoothingQuality = 'high';
        return {canvas, context};
    }
    _region(job, alternate) {
        if (job.tab && !job.tab.isCurrentTab()) throw new Error('La pestaña compartida cambió.');
        if (!job.tab || job.monitors) return normalizeCaptureRegion(alternate || this.source, !alternate && this.options.getRegion ? this.options.getRegion() : null);
        const video = job.tab.video;
        return {x:0, y:0, width:video.videoWidth, height:video.videoHeight};
    }
    _openTab(job, ready) {
        const current = () => this.photo === job || this.record === job;
        const fail = error => {
            if (this.photo === job) this._cancelPhoto(error);
            if (this.record === job) this._failRecord(job, error);
        };
        job.tab = new TabCapture(this.window, this.document, () => {
            if (this.record === job && job.started) this.stopRecording();
            else fail(new Error('Se dejó de compartir la pestaña antes de capturar.'));
        });
        this.message = 'Comparte esta misma pestaña del simulador.';
        job.pickerTimer = this.schedule(() => fail(new Error('Se agotó el tiempo para compartir la pestaña.')), 90000);
        job.tab.open(!!job.sound?.tabSound, this.record === job || job.manual, job.limits?.maxWidth || (job.quality==='uhd' ? 3840 : 0)).then(() => {
            if (!current()) return;
            this.unschedule(job.pickerTimer);
            if (!this._isCurrent(job) || this.document.hidden) return fail(abortError('La vista cambió durante la captura.'));
            try {
                if (!job.manual && job.monitors && this.photo === job) this.options.closeCamera?.();
                ready(); this._emit();
            } catch (error) { fail(new Error(safeMessage(error))); }
        }, fail);
    }
    _releaseTab(job) {
        if (!job.tab) return;
        this.unschedule(job.pickerTimer);
        job.tab.close();
    }
    _copy(job, alternate) {
        const region = this._region(job, alternate), canvas = job.canvas, context = job.context;
        const frame = fitFrame(region.width, region.height, canvas.width, canvas.height);
        context.fillStyle = '#101b23'; context.fillRect(0, 0, canvas.width, canvas.height);
        if (job.replay) job.replayFrame=frame;
        const presentation = !alternate && (!job.tab || job.monitors) && this.options.presentation?.();
        if (presentation?.readyState >= 2 && presentation.videoWidth && presentation.videoHeight) {
            if (job.replay) job.replayFrame=null;
            const dest = fitFrame(presentation.videoWidth,presentation.videoHeight,canvas.width,canvas.height);
            context.drawImage(presentation,dest.x,dest.y,dest.width,dest.height);
            return;
        }
        const input = job.tab && !job.monitors ? job.tab.video : alternate || this.source;
        context.drawImage(input, region.x, region.y, region.width, region.height, frame.x, frame.y, frame.width, frame.height);
        if (job.monitors && !alternate) this.options.drawMonitors?.(context, job.tab.video, frame);
    }
    _releaseCanvas(job) { if (job.canvas) { job.canvas.width = 1; job.canvas.height = 1; job.canvas = null; job.context = null; } }
    _label() { try { return typeof this.options.label === 'function' ? this.options.label() : this.options.label; } catch (_) { return 'escenario'; } }
    _result(kind, blob, job) {
        return {kind, blob, filename:captureFilename(this._label(), kind, blob.type), mimeType:blob.type, width:job.width, height:job.height,
            durationMs:kind === 'video' ? Math.max(0, finite(job.endedAt, this.now()) - job.startedAt) : undefined, frames:job.frames || 1};
    }
    _publish(result) {
        this.lastCapture = {kind:result.kind, filename:result.filename, mimeType:result.mimeType, width:result.width, height:result.height, bytes:result.blob.size, durationMs:result.durationMs};
        for (const callback of this.captureListeners) { try { callback(result); } catch (_) {} }
    }

    _plannedSize(job) {
        try {
            if (this.photo === job && this._canRenderPhoto(job)) {
                const plan = this.options.graphics?.photoSize?.(job.limits);
                if (plan) return {width:plan.width,height:plan.height};
            }
            const {width,height}=this._region(job);
            return fitCaptureSize(width,height,job.limits);
        } catch (_) { return null; }
    }
    _canRenderPhoto(job) {
        return !this.context.xr && !this.record && !this.options.getRegion && (!job.tab || job.monitors) &&
            !this.options.presentation?.() && !!job.quality;
    }
    _frameSetup(job, launch) {
        if (!job.manual) return launch();
        this.options.closeCamera?.();
        if (job.tab && !job.monitors) job.tab.watchMenus(() => this._emit());
        job.launch=launch;
        this.message='Encuadra la escena y confirma cuando estés listo.';
        this._emit();
    }
    confirmCapture() {
        this._syncContext();
        const job=this.photo || this.record;
        if (!job?.launch || !this._isCurrent(job) || this._reason()) return false;
        const launch=job.launch;
        job.launch=null;
        // Isolated controls never enter the video. Otherwise allow the tab
        // compositor to replace the frame containing the shutter button.
        const isolated=job.tab?.isolated && !this.document.fullscreenElement;
        if (job.tab) job.tabReadyAt=this.now()+(isolated ? 0 : 150);
        try {
            launch();
            this._emit();
            return true;
        } catch (error) {
            if (this.photo===job) this._cancelPhoto(error);
            else this._failRecord(job,error);
            return false;
        }
    }

    // The original API accepts false for canvas and true for the complete
    // tab. 'monitors' shares the tab but clips it to the 3D monitor faces.
    capturePhoto(mode = false, options = {}) {
        this._syncContext(); const state = this.getState();
        if (!state.canPhoto || (mode && (this.record || state.xr))) return Promise.reject(new Error(state.blockedReason || 'Espera a que termine la captura actual.'));
        const pending = deferred();
        const quality=Object.prototype.hasOwnProperty.call(photoProfiles,options.quality) ? options.quality : null;
        const limits={...photoProfiles[quality],...this.options.photo,photo:true};
        const job = this.photo = {pending, quality, limits, manual:!!options.manual, monitors:mode === 'monitors', epoch:this.epoch, identity:this.context.identity, source:this.source, encoding:false, readyAt:Infinity};
        const prepare = () => this._frameSetup(job, () => {
            job.readyAt = job.tabReadyAt ?? this.now();
            job.timer = this.schedule(() => {
                if (this.photo === job) this._cancelPhoto(new Error('No llegó un fotograma nuevo. Vuelve al escenario y prueba otra vez.'));
            }, this.startTimeoutMs);
            this.message = 'Preparando foto del escenario…';
        });
        if (mode) this._openTab(job, prepare);
        else prepare();
        this._emit(); return pending.promise;
    }
    _cancelPhoto(error) {
        const photo = this.photo; if (!photo) return;
        this.photo = null; photo.still?.release(); this.unschedule(photo.timer); this._releaseTab(photo); photo.closeEncoder?.(); this._releaseCanvas(photo); photo.pending.reject(error);
        if (error.name !== 'AbortError') this.message = error.message; this._emit();
    }
    _capturePhotoFrame(alternate) {
        const job = this.photo; if (!job || job.encoding || this.now() < job.readyAt) return;
        try {
            if (!job.still && !alternate && this._canRenderPhoto(job)) {
                job.still=this.options.graphics?.requestPhotoFrame?.(job.limits);
                if (job.still) return;
            }
            const region = this._region(job,alternate), size = fitCaptureSize(region.width,region.height,job.limits);
            Object.assign(job, this._newCanvas(size), size); this._copy(job,alternate);
            job.still?.release(); job.still=null;
            job.encoding = true; this._releaseTab(job);
            this.unschedule(job.timer);
            job.timer = this.schedule(() => {
                if (this.photo === job) this._cancelPhoto(new Error('El navegador tardó demasiado en guardar el PNG. Prueba otra vez.'));
            }, job.quality==='eight'?60000:30000);
            this.message = 'Guardando foto…'; this._emit();
            encodePhoto(this.window, job, blob => {
                if (this.photo !== job || !this._isCurrent(job)) {
                    if (this.photo === job) this._cancelPhoto(abortError('El escenario cambió durante la captura.'));
                    return;
                }
                if (!blob || !blob.size || blob.type !== 'image/png') { this._cancelPhoto(new Error('No se pudo guardar la foto. Prueba otra vez.')); return; }
                this.photo = null; this.unschedule(job.timer); this._releaseCanvas(job);
                const result = this._result('photo', blob, job); this.message = 'Foto PNG · '+result.width+' × '+result.height+' px';
                this._publish(result); job.pending.resolve(result); this._emit();
            });
        } catch (error) { this._cancelPhoto(new Error(safeMessage(error))); }
    }

    startRecording(quality = 'uhd', mode = false, audio = {}, options = {}) {
        this._syncContext(); const reason = this._recordReason();
        if (mode && this.context.xr) return Promise.reject(Error('En RV se graba la vista 3D del visor.'));
        if (reason || this.record || this.photo) return Promise.reject(new Error(reason || 'Ya hay una captura en curso.'));
        const start = deferred(), finish = deferred();
        const room = this.options.roomMedia?.();
        const sound = {tabSound:!!(mode && audio.tabSound), microphone:!!audio.microphone, voices:!!(room && audio.voices), inRoom:!!room};
        const local = !mode && !this.context.xr && options.manual && options.clip;
        if (local && audio.monitorSound) sound.monitorSound = true;
        const useAudio = sound.tabSound || sound.voices || sound.microphone || sound.monitorSound;
        const limits={...videoLimits(quality),...this.options.video,even:true};
        const job = this.record = {start, finish, quality, sound, limits, manual:!!options.manual, meeting:this.options.meetingId?.(), videoScope:this.context.videoScope, monitors:mode === 'monitors', epoch:this.epoch, identity:this.context.identity, source:this.source,
            buffer:new RecordingBuffer(this.Blob), frames:0, started:false, stopping:false, finished:false, lastFrame:-Infinity};
        if (!mode && !local && options.replay && options.manual && !this.context.xr) job.replay=new ReplayTrack();
        this.phase = 'preparing';
        const prepare = () => {
            if (job.clip) {
                const video = job.clip.video;
                if (!video.src || video.error) throw Error('El monitor ya no está disponible.');
                video.muted = !sound.monitorSound;
                video.play().catch(() => {
                    if (job === this.record && !job.stopping) this._failRecord(job,Error('No se pudo reproducir el vídeo del monitor.'));
                });
            }
            if (!this.context.xr) {
                if (!mode || job.monitors) this.options.graphics?.setVideoCapture(true, quality);
                if (!job.manual) this.options.closeCamera?.();
                if (!job.manual && job.tab && !job.monitors) job.tab.watchMenus(() => this._emit());
            }
            const region = this._region(job), size = fitCaptureSize(region.width, region.height, limits);
            Object.assign(job, this._newCanvas(size), size);
            job.startTimer = this.schedule(() => this._failRecord(job, new Error('No llegó un fotograma nuevo. Vuelve al escenario para grabar.')), this.startTimeoutMs);
            this.message = 'Preparando grabación…';
        };
        const setup = () => {
            if (!useAudio && !local) return this._frameSetup(job,prepare);
            const fail = error => { if (job === this.record) this._failRecord(job,error); };
            const pending = [];
            if (local) {
                job.clip = this.options.monitorView?.()?.recordingClip(local.target,local.file);
                if (!job.clip) return fail(Error('El monitor cambió o está ocupado. Vuelve a elegir el vídeo.'));
                const video = job.clip.video;
                job.clipError = () => {
                    if (job.started) this.stopRecording();
                    else fail(Error('No se pudo leer el vídeo. Prueba un MP4 compatible con tu dispositivo.'));
                };
                video.addEventListener('error', job.clipError, {once:true});
                // Decode a muted frame for composition, then wait for the shutter.
                pending.push(video.play().then(() => {
                    if (job !== this.record) return;
                    video.pause();
                    if (!video.videoWidth || !video.videoHeight) throw Error('El archivo no contiene imágenes de vídeo.');
                    video.currentTime = 0;
                }, job.clipError));
            }
            if (useAudio) {
                job.audio = new CaptureAudio(this.window,sound,()=>this.options.roomMedia?.()===room ? room : null,()=>{
                    if (this.record === job) this.stopRecording();
                });
                pending.push(job.audio.open(job.tab,job.clip?.video));
            }
            this.message = local ? 'Preparando el monitor…' : 'Preparando el sonido…';
            job.audioTimer = this.schedule(()=>fail(Error('Se agotó la espera de los medios.')),60000);
            Promise.all(pending).then(()=>{
                if (job !== this.record) return;
                this.unschedule(job.audioTimer);
                if (!this._isCurrent(job) || this.document.hidden) throw abortError('La vista cambió durante la captura.');
                this._frameSetup(job,prepare); this._emit();
            }).catch(fail);
        };
        try {
            if (mode) this._openTab(job, setup);
            else setup();
            this._emit();
        } catch (error) { this._failRecord(job, new Error(safeMessage(error))); }
        return start.promise;
    }
    _beginRecording(job) {
        let stream = job.canvas.captureStream(0), tracks = stream.getVideoTracks(); job.stream = stream;
        if (!tracks.length) throw new Error('No hay una pista de vídeo disponible.');
        if (typeof tracks[0].requestFrame !== 'function') {
            for (const track of stream.getTracks()) track.stop();
            stream = job.canvas.captureStream(this.fps); job.stream = stream; tracks = stream.getVideoTracks();
        }
        if (!tracks.length || (stream.getAudioTracks && stream.getAudioTracks().length)) throw new Error('La captura debe contener solamente la vista 3D.');
        if (job.audio) stream.addTrack(job.audio.track);
        job.track = tracks[0]; job.onEnded = () => { if (!job.finished && !job.stopping) this._failRecord(job, new Error('El navegador interrumpió la grabación.')); };
        if (job.track.addEventListener) job.track.addEventListener('ended', job.onEnded);
        // Target ~0.25 bits per pixel per frame, capped for 4K. Do not
        // enlarge the render surface or change the quality of the live view.
        const target = clamp(Math.round(job.width * job.height * this.fps / 4000000), 6, 45) * 1000000;
        const bitrate = clamp(finite(this.options.videoBitsPerSecond, target), 1000000, 50000000);
        const recorder = job.recorder = startRecorder(this.Recorder, stream, job, bitrate);
        recorder.ondataavailable = event => {
            if (job.finished || !this._isCurrent(job)) return;
            const data = event.data; if (!data || !data.size) return;
            try { job.buffer.append(data); }
            catch (_) { this._failRecord(job, new Error('No hay suficientes recursos para almacenar la grabación en este dispositivo.')); }
        };
        recorder.onerror = () => this._failRecord(job, new Error('El navegador no pudo continuar grabando. Prueba un vídeo más corto.'));
        recorder.onstop = () => this._finishRecord(job);
        job.started = true; job.startedAt = this.now(); this.unschedule(job.startTimer);
        this._showRecording(job);
        job.start.resolve({width:job.width,height:job.height,mimeType:recorder.mimeType}); this._emit();
    }
    _showRecording(job) {
        this.phase = 'recording';
        const recorder = job.recorder;
        this.message = 'Grabando ' + (recordingFormat(recorder.mimeType) || 'vídeo') + ' · ' + job.width + ' × ' + job.height + (job.audio ? ' · Con audio.' : ' · Sin audio.');
    }
    _pauseScene(job) {
        job.pausedAt = this.now();
        job.tabReadyAt = null;
        try { job.recorder.pause(); }
        catch (_) {
            // Some embedded recorders can't pause. No frames are copied while
            // parked. Silence only our output mix and retain the same encoder.
            job.holdingFrame = job.recorder.state === 'recording';
            if (job.holdingFrame && job.audio?.track) job.audio.track.enabled = false;
        }
        this.message = 'En pausa · La grabación continuará al volver al recorrido.';
        if (!job.tab || job.monitors) this._restoreGraphics();
    }
    _resumeScene(job, now) {
        if (!this.context.xr && (!job.tab || job.monitors)) this.options.graphics?.setVideoCapture(true, job.quality);
        if (job.holdingFrame) {
            if (job.audio?.track) job.audio.track.enabled = true;
            job.holdingFrame = false;
        } else {
            job.recorder.resume();
            job.startedAt += now - job.pausedAt;
        }
        job.pausedAt = null;
        this._showRecording(job);
        this._emit();
    }
    _restoreGraphics() {
        try { this.options.graphics?.setVideoCapture(false); } catch (_) { /* Never lose a finished clip on context loss. */ }
    }
    _closeAudio(job) {
        this.unschedule(job.audioTimer);
        job.audio?.close();
        if (job.clip) {
            job.clip.video.removeEventListener('error',job.clipError);
            job.clip.release();
            job.clip = null;
        }
    }
    _cleanupRecord(job) {
        this._closeAudio(job);
        this._releaseTab(job);
        this.unschedule(job.startTimer); this.unschedule(job.stopTimer);
        if (job.track && job.track.removeEventListener) job.track.removeEventListener('ended', job.onEnded);
        if (job.recorder) { job.recorder.ondataavailable = null; job.recorder.onerror = null; job.recorder.onstop = null; }
        if (job.stream) { for (const track of job.stream.getTracks()) { try { track.stop(); } catch (_) {} } }
        job.buffer = null; job.stream = null; job.track = null; job.recorder = null; this._releaseCanvas(job);
        if (!job.tab || job.monitors) this._restoreGraphics();
    }
    _failRecord(job, error) {
        if (!job || job.finished) return; job.finished = true;
        if (this.record === job) this.record = null;
        if (job.recorder) { job.recorder.ondataavailable = null; job.recorder.onerror = null; job.recorder.onstop = null; try { if (job.recorder.state !== 'inactive') job.recorder.stop(); } catch (_) {} }
        this._cleanupRecord(job); job.start.reject(error); job.finish.reject(error);
        this.phase = this.disposed ? 'disposed' : 'idle'; if (error.name !== 'AbortError') this.message = error.message; this._emit();
    }
    async _finishRecord(job) {
        if (!job || job.finished || job.finalizing) return;
        job.finalizing = true;
        this.unschedule(job.stopTimer);
        this._closeAudio(job);
        this._releaseTab(job);
        if (!this._isCurrent(job)) { this._failRecord(job, abortError('El escenario cambió durante la grabación.')); return; }
        const type = job.buffer.type || job.recorder?.mimeType;
        if (!job.frames || !job.buffer.size || !/^video\/(webm|mp4)(?:;|$)/i.test(type || '')) { this._failRecord(job, new Error('La grabación no generó un vídeo válido. Inténtalo otra vez.')); return; }
        let blob;
        try { blob = job.buffer.finish(type); }
        catch (_) { this._failRecord(job, new Error('No se pudo guardar el vídeo completo. Revisa el espacio disponible.')); return; }
        let indexWarning = false;
        if (recordingFormat(type)==='MP4' && blob.size>=32) {
            try { blob = await seekableMP4(blob); }
            catch (_) { indexWarning = true; }
            if (job.finished || this.record !== job) return;
            if (!this._isCurrent(job)) return this._failRecord(job,abortError('La vista cambió durante el guardado.'));
        }
        const result = this._result('video', blob, job);
        if (job.replay?.rows.length) result.replay=job.replay;
        else if (job.replay) result.noMonitor=true;
        job.finished = true; if (this.record === job) this.record = null; this._cleanupRecord(job);
        this.phase = 'idle'; this.message = recordingFormat(type) + ' · ' + result.width + ' × ' + result.height + ' px' + (job.audio ? job.heardAudio ? ' · Audio' : ' · Sin señal de audio detectada' : ' · Sin audio') + (indexWarning ? ' · Índice original, la búsqueda puede ser limitada.' : '');
        if (result.replay) this.message = result.replay.full ? 'Se alcanzó el límite de enlaces. La escena 3D continúa.' : 'Recorrido listo para reproducir en SmartTwin.';
        if (result.noMonitor) this.message+=' · El monitor no apareció en la toma.';
        this._publish(result); job.finish.resolve(result); this._emit();
    }
    stopRecording() {
        this._syncContext(); const job = this.record; if (!job) return Promise.resolve(null);
        if (!job.started) { this.cancel('Grabación cancelada antes del primer fotograma.'); return Promise.resolve(null); }
        if (job.stopping) return job.finish.promise;
        job.stopping = true; this._closeAudio(job); this._releaseTab(job); job.endedAt = job.holdingFrame ? this.now() : job.pausedAt ?? this.now(); this.phase = 'stopping'; this.message = 'Preparando vídeo para descargar…';
        job.stopTimer = this.schedule(() => this._failRecord(job, new Error('El navegador no pudo finalizar el vídeo.')), 10000);
        try { if (job.recorder.state !== 'inactive') job.recorder.stop(); else this._finishRecord(job); } catch (error) { this._failRecord(job, new Error(safeMessage(error))); }
        this._emit(); return job.finish.promise;
    }
    _abort(reason, invalidate) {
        if (invalidate) { this.epoch++; this.lastCapture = null; }
        this.message = reason || 'Captura cancelada.';
        if (this.photo) this._cancelPhoto(abortError(this.message));
        if (this.record) this._failRecord(this.record, abortError(this.message));
        this.phase = this.disposed ? 'disposed' : 'idle'; this._emit();
    }
    cancel(reason) { if (!this.disposed) this._abort(reason || 'Captura descartada.', true); }

    _frameReady(job, alternate, now) {
        // The tab compositor can still show the previous camera dialog or
        // gallery for a few frames after the WebGL surface has changed.
        if (!job.tab) return true;
        if (!this.options.monitorObscured) return !job.tabReadyAt || now >= job.tabReadyAt;
        if (job.monitors && !alternate && this.options.monitorObscured()) {
            job.tabReadyAt = null;
            return false;
        }
        if (!job.monitors && job.started && job.pausedAt == null) return true;
        job.tabReadyAt ??= now + 150;
        return now >= job.tabReadyAt;
    }
    afterRender(alternate, mirrored = false) {
        if (this.disposed) return; this._syncContext();
        if (this._reason() || this.context.xr !== mirrored) return;
        if (this.photo) this._capturePhotoFrame(alternate);
        const job = this.record, now = this.now();
        if (job?.audio?.track && !job.stopping) {
            try { job.audio.update(); }
            catch (_) { this.stopRecording(); return; }
        }
        if (job?.canvas && !job.stopping && now - job.lastFrame >= 1000 / this.fps - .5 && this._frameReady(job, alternate, now)) {
            try {
                if (job.pausedAt != null) this._resumeScene(job, now);
                this._copy(job, alternate); job.frames++; if (!job.started) this._beginRecording(job);
                if (job.replay) {
                    try { job.replay.sample(Math.max(0,now-job.startedAt),job.replayFrame,()=>this.options.monitorSurface?.()?.replayPanel?.()); }
                    catch { job.replay.full=true; }
                }
                if (job.track && typeof job.track.requestFrame === 'function') job.track.requestFrame();
                job.lastFrame = now;
            } catch (error) { this._failRecord(job, new Error(safeMessage(error))); }
        }
        if (now - this.lastEmit >= 250) {
            this.lastEmit = now;
            if (job?.started && job.audio?.signal()) job.heardAudio = true;
            this._emit();
        }
    }
    dispose() {
        if (this.disposed) return; this.disposed = true; this._abort('Captura cerrada.', true);
        if (this.source && this.source.removeEventListener) { this.source.removeEventListener('webglcontextlost', this.onLost); this.source.removeEventListener('webglcontextrestored', this.onRestored); }
        if (this.document && this.document.removeEventListener) this.document.removeEventListener('visibilitychange', this.onVisibility);
        if (this.window.removeEventListener) this.window.removeEventListener('pagehide', this.onPageHide);
        this.source = null; this.listeners.clear(); this.captureListeners.clear();
    }
}
