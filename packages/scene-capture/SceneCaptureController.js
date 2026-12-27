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

export function fitCaptureSize(width, height, options = {}) {
    width = finite(width, 0); height = finite(height, 0);
    if (width < 1 || height < 1) throw new Error('La vista de captura está vacía.');
    const maxWidth = clamp(finite(options.maxWidth, 3840), 2, 4096);
    const maxHeight = clamp(finite(options.maxHeight, 3840), 2, 4096);
    const maxPixels = clamp(finite(options.maxPixels, 8294400), 4, 16777216);
    const scale = Math.min(1, maxWidth / width, maxHeight / height, Math.sqrt(maxPixels / (width * height)));
    let w = Math.max(1, Math.floor(width * scale)), h = Math.max(1, Math.floor(height * scale));
    if (options.even) { w -= w % 2; h -= h % 2; if (w < 2 || h < 2) throw new Error('La vista es demasiado pequeña para grabar.'); }
    return {width:w, height:h};
}

export function fitFrame(sourceWidth, sourceHeight, width, height) {
    const scale = Math.min(width / sourceWidth, height / sourceHeight), w = sourceWidth * scale, h = sourceHeight * scale;
    return {x:(width - w) / 2, y:(height - h) / 2, width:w, height:h};
}

function recordingTypes(Recorder, size) {
    if (!Recorder) return [];
    if (typeof Recorder.isTypeSupported !== 'function') return [''];
    // H.264 High Profile at up to 30 fps. Round each axis to full 16px
    // macroblocks, including portrait and non-standard viewport sizes.
    const blocks = size ? Math.ceil(size.width / 16) * Math.ceil(size.height / 16) : 0;
    const level = blocks <= 8192 ? '28' : blocks <= 22080 ? '32' : '33';
    const types = ['video/mp4;codecs=avc1', 'video/mp4', 'video/webm;codecs=vp8', 'video/webm;codecs=vp9', 'video/webm'];
    if (blocks <= 36864) types.unshift('video/mp4;codecs=avc1.6400' + level);
    return types.filter(type => {
        try { return Recorder.isTypeSupported(type); } catch (_) { return false; }
    });
}

export function chooseRecordingMime(Recorder, size) {
    return recordingTypes(Recorder, size)[0] ?? null;
}

function startRecorder(Recorder, stream, size, videoBitsPerSecond) {
    // A reported codec can still fail during allocation on a particular GPU.
    for (const mimeType of recordingTypes(Recorder, size)) {
        let recorder;
        try {
            recorder = new Recorder(stream, mimeType ? {mimeType, videoBitsPerSecond} : {videoBitsPerSecond});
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
        this.maxDurationMs = clamp(finite(options.maxDurationMs, 120000), 1000, 300000);
        this.maxBytes = clamp(finite(options.maxBytes, 134217728), 1048576, 268435456);
        this.startTimeoutMs = clamp(finite(options.startTimeoutMs, 5000), 100, 15000);
        this.onLost = event => { if (event && event.preventDefault) event.preventDefault(); this.sourceLost = true; this._abort('La vista 3D se ha interrumpido. Espera a que se recupere.', false); };
        this.onRestored = () => { this.sourceLost = false; this.message = 'Vista recuperada. Puedes iniciar una nueva captura.'; this._emit(); };
        this.onVisibility = () => {
            if (!this.document || !this.document.hidden) return;
            this._syncContext();
            if (this.photo) this._cancelPhoto(abortError('La captura se canceló al ocultar la página.'));
            if (this.record) {
                if (this.record.started) { this.message = 'Grabación finalizada al ocultar la página.'; this.stopRecording(); }
                else this.cancel('Grabación cancelada: la página está oculta.');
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
            const previous = this.contextKey; this.context = value; this.contextKey = key;
            // A room change can keep an already running video in the same
            // authenticated project. Photos and pending requests stay room-bound.
            if (this._sameVideoScope(this.record, value) && value.active && !value.xr) {
                if (this.photo) this._cancelPhoto(abortError('La sala cambió durante la foto.'));
                this.record.identity = value.identity;
            } else if (previous !== null) this._abort(value.xr ? 'Sal de RV para capturar la vista de escritorio.' : !value.active ? 'Abre un escenario para capturar su vista.' : 'El escenario cambió. Inicia una nueva captura.', true);
        }
        // A handoff must be announced before replacing a renderer. A different
        // user, project, lost context or an unannounced canvas still aborts.
        this.context = value;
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

    setContext(context) { if (this.disposed) return; this.context = Object.assign({}, this.context, context); this._syncContext(); this._emit(); }
    _reason() {
        const context = this._readContext();
        if (this.disposed) return 'La captura está cerrada.';
        if (context.xr) return 'Sal de RV para capturar la vista de escritorio.';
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
        return context.active && !context.xr && !this.sourceLost &&
            (context.identity === job.identity || this._sameVideoScope(job, context));
    }
    getState() {
        const record = this.record, blockedReason = this._reason(), recordingReason = this._recordReason();
        return {phase:this.phase, busy:!!(this.photo || record), photoPending:!!this.photo, recording:!!(record && record.started && !record.stopping), preparing:!!(record && !record.started),
            transition:this.context.transition, elapsedMs:record?.started ? Math.max(0, (record.pausedAt ?? this.now()) - record.startedAt) : 0,
            photoCountdown:this.photo?.tab && Number.isFinite(this.photo.readyAt) ? Math.max(0, Math.ceil((this.photo.readyAt - this.now()) / 1000)) : 0,
            canIncludeMenus:canCaptureTab(this.window), withMenus:!!(this.photo?.tab || record?.tab) && !(this.photo?.monitors || record?.monitors),
            monitors:!!(this.photo?.monitors || record?.monitors), canComposite:!!this.options.drawMonitors,
            canPhoto:!blockedReason && !this.photo && !record?.tab && this.phase !== 'stopping',
            canRecord:!recordingReason && !record && !this.photo,
            blockedReason, recordingReason, message:this.message, epoch:this.epoch, maxDurationMs:this.maxDurationMs, maxBytes:this.maxBytes,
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
        job.tab.open().then(() => {
            if (!current()) return;
            this.unschedule(job.pickerTimer);
            if (!this._isCurrent(job) || this.document.hidden) return fail(abortError('La vista cambió durante la captura.'));
            try {
                if (job.monitors) this.options.closeCamera?.();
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

    // The original API accepts false for canvas and true for the complete
    // tab. 'monitors' shares the tab but clips it to the 3D monitor faces.
    capturePhoto(mode = false) {
        this._syncContext(); const state = this.getState();
        if (!state.canPhoto || (mode && this.record)) return Promise.reject(new Error(state.blockedReason || 'Espera a que termine la captura actual.'));
        const pending = deferred();
        const job = this.photo = {pending, monitors:mode === 'monitors', epoch:this.epoch, identity:this.context.identity, source:this.source, encoding:false, readyAt:Infinity};
        const prepare = () => {
            const delay = mode ? 3000 : 0;
            job.readyAt = this.now() + delay;
            job.timer = this.schedule(() => {
                if (this.photo === job) this._cancelPhoto(new Error('No llegó un fotograma nuevo. Vuelve al escenario y prueba otra vez.'));
            }, this.startTimeoutMs + delay);
            this.message = mode ? 'Puedes cerrar este panel antes de la foto.' : 'Preparando foto del escenario…';
        };
        if (mode) this._openTab(job, prepare);
        else prepare();
        this._emit(); return pending.promise;
    }
    _cancelPhoto(error) {
        const photo = this.photo; if (!photo) return;
        this.photo = null; this.unschedule(photo.timer); this._releaseTab(photo); photo.closeEncoder?.(); this._releaseCanvas(photo); photo.pending.reject(error);
        if (error.name !== 'AbortError') this.message = error.message; this._emit();
    }
    _capturePhotoFrame() {
        const job = this.photo; if (!job || job.encoding || this.now() < job.readyAt) return;
        try {
            const region = this._region(job), size = fitCaptureSize(region.width, region.height, this.options.photo);
            Object.assign(job, this._newCanvas(size), size); this._copy(job); job.encoding = true; this._releaseTab(job);
            this.unschedule(job.timer);
            job.timer = this.schedule(() => {
                if (this.photo === job) this._cancelPhoto(new Error('El navegador tardó demasiado en guardar el PNG. Prueba otra vez.'));
            }, 30000);
            this.message = 'Guardando foto…'; this._emit();
            encodePhoto(this.window, job, blob => {
                if (this.photo !== job || !this._isCurrent(job)) {
                    if (this.photo === job) this._cancelPhoto(abortError('El escenario cambió durante la captura.'));
                    return;
                }
                if (!blob || !blob.size || blob.type !== 'image/png') { this._cancelPhoto(new Error('No se pudo guardar la foto. Prueba otra vez.')); return; }
                this.photo = null; this.unschedule(job.timer); this._releaseCanvas(job);
                const result = this._result('photo', blob, job); this.message = 'Foto lista. Descarga disponible en este dispositivo.';
                this._publish(result); job.pending.resolve(result); this._emit();
            });
        } catch (error) { this._cancelPhoto(new Error(safeMessage(error))); }
    }

    startRecording(quality = 'uhd', mode = false) {
        this._syncContext(); const reason = this._recordReason();
        if (reason || this.record || this.photo) return Promise.reject(new Error(reason || 'Ya hay una captura en curso.'));
        const start = deferred(), finish = deferred();
        const job = this.record = {start, finish, quality, videoScope:this.context.videoScope, monitors:mode === 'monitors', epoch:this.epoch, identity:this.context.identity, source:this.source,
            chunks:[], bytes:0, frames:0, started:false, stopping:false, finished:false, lastFrame:-Infinity};
        this.phase = 'preparing';
        const prepare = () => {
            if (!mode || job.monitors) this.options.graphics?.setVideoCapture(true, quality);
            const limits = quality === 'hd' ? {maxWidth:1920,maxHeight:1920,maxPixels:2073600} : {};
            const region = this._region(job), size = fitCaptureSize(region.width, region.height, {...limits, ...this.options.video, even:true});
            Object.assign(job, this._newCanvas(size), size);
            job.startTimer = this.schedule(() => this._failRecord(job, new Error('No llegó un fotograma nuevo. Vuelve al escenario para grabar.')), this.startTimeoutMs);
            this.message = 'Preparando grabación…';
        };
        try {
            if (mode) this._openTab(job, prepare);
            else prepare();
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
            if (job.bytes + data.size > this.maxBytes || job.chunks.length >= 1024) { this._failRecord(job, new Error('La grabación superó el tamaño permitido. Inicia un vídeo más corto.')); return; }
            job.chunks.push(data); job.bytes += data.size;
            if (!job.stopping && job.bytes >= this.maxBytes * .9) { this.message = 'Grabación finalizada al alcanzar el límite de tamaño.'; this.stopRecording(); }
        };
        recorder.onerror = () => this._failRecord(job, new Error('El navegador no pudo continuar grabando. Prueba un vídeo más corto.'));
        recorder.onstop = () => this._finishRecord(job);
        job.started = true; job.startedAt = this.now(); this.unschedule(job.startTimer);
        this._armRecording(job);
        job.start.resolve({width:job.width,height:job.height,mimeType:recorder.mimeType}); this._emit();
    }
    _armRecording(job) {
        const remaining = Math.max(0, this.maxDurationMs - (this.now() - job.startedAt));
        job.durationTimer = this.schedule(() => { if (this.record === job && !job.stopping) this.stopRecording(); }, remaining);
        this.phase = 'recording';
        const recorder = job.recorder;
        this.message = 'Grabando ' + (recordingFormat(recorder.mimeType) || 'vídeo') + ' · ' + job.width + ' × ' + job.height + (job.monitors ? ' · Con monitores web, sin audio.' : job.tab ? ' · Con menús, sin audio.' : ' · Sin audio ni menús.');
    }
    _pauseScene(job) {
        job.pausedAt = this.now();
        try {
            job.recorder.pause();
            job.tabReadyAt = null;
            this.unschedule(job.durationTimer);
            job.durationTimer = this.schedule(() => {
                if (this.record === job && job.pausedAt != null) this.stopRecording();
            }, 120000);
            this.message = 'En pausa · Elige otro escenario o detén el vídeo. Se guardará en 2 min.';
            if (!job.tab || job.monitors) this._restoreGraphics();
        } catch (_) { this.stopRecording(); }
    }
    _resumeScene(job, now) {
        if (!job.tab || job.monitors) this.options.graphics?.setVideoCapture(true, job.quality);
        job.recorder.resume();
        job.startedAt += now - job.pausedAt;
        job.pausedAt = null;
        this.unschedule(job.durationTimer);
        this._armRecording(job);
        this._emit();
    }
    _restoreGraphics() {
        try { this.options.graphics?.setVideoCapture(false); } catch (_) { /* Never lose a finished clip on context loss. */ }
    }
    _cleanupRecord(job) {
        this._releaseTab(job);
        this.unschedule(job.startTimer); this.unschedule(job.durationTimer); this.unschedule(job.stopTimer);
        if (job.track && job.track.removeEventListener) job.track.removeEventListener('ended', job.onEnded);
        if (job.recorder) { job.recorder.ondataavailable = null; job.recorder.onerror = null; job.recorder.onstop = null; }
        if (job.stream) { for (const track of job.stream.getTracks()) { try { track.stop(); } catch (_) {} } }
        job.chunks = []; job.stream = null; job.track = null; job.recorder = null; this._releaseCanvas(job);
        if (!job.tab || job.monitors) this._restoreGraphics();
    }
    _failRecord(job, error) {
        if (!job || job.finished) return; job.finished = true;
        if (this.record === job) this.record = null;
        if (job.recorder) { job.recorder.ondataavailable = null; job.recorder.onerror = null; job.recorder.onstop = null; try { if (job.recorder.state !== 'inactive') job.recorder.stop(); } catch (_) {} }
        this._cleanupRecord(job); job.start.reject(error); job.finish.reject(error);
        this.phase = this.disposed ? 'disposed' : 'idle'; if (error.name !== 'AbortError') this.message = error.message; this._emit();
    }
    _finishRecord(job) {
        if (!job || job.finished) return;
        if (!this._isCurrent(job)) { this._failRecord(job, abortError('El escenario cambió durante la grabación.')); return; }
        const type = job.chunks[0]?.type || job.recorder?.mimeType;
        if (!job.frames || !job.bytes || !/^video\/(webm|mp4)(?:;|$)/i.test(type || '')) { this._failRecord(job, new Error('La grabación no generó un vídeo válido. Inténtalo otra vez.')); return; }
        const blob = new this.Blob(job.chunks, {type}), result = this._result('video', blob, job);
        job.finished = true; if (this.record === job) this.record = null; this._cleanupRecord(job);
        this.phase = 'idle'; this.message = recordingFormat(type) + ' · ' + result.width + ' × ' + result.height + ' px · Descarga disponible.';
        this._publish(result); job.finish.resolve(result); this._emit();
    }
    stopRecording() {
        this._syncContext(); const job = this.record; if (!job) return Promise.resolve(null);
        if (!job.started) { this.cancel('Grabación cancelada antes del primer fotograma.'); return Promise.resolve(null); }
        if (job.stopping) return job.finish.promise;
        job.stopping = true; this._releaseTab(job); job.endedAt = job.pausedAt ?? this.now(); this.phase = 'stopping'; this.message = 'Preparando vídeo para descargar…'; this.unschedule(job.durationTimer);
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
        if (!job.tab || !this.options.monitorObscured) return true;
        if (job.monitors && !alternate && this.options.monitorObscured()) {
            job.tabReadyAt = null;
            return false;
        }
        if (!job.monitors && job.pausedAt == null) return true;
        job.tabReadyAt ??= now + 150;
        return now >= job.tabReadyAt;
    }
    afterRender(alternate) {
        if (this.disposed) return; this._syncContext(); if (this._reason()) return;
        if (this.photo) this._capturePhotoFrame();
        const job = this.record, now = this.now();
        if (job?.canvas && !job.stopping && now - job.lastFrame >= 1000 / this.fps - .5 && this._frameReady(job, alternate, now)) {
            try {
                if (job.pausedAt != null) this._resumeScene(job, now);
                this._copy(job, alternate); job.frames++; if (!job.started) this._beginRecording(job);
                if (job.track && typeof job.track.requestFrame === 'function') job.track.requestFrame();
                job.lastFrame = now;
            } catch (error) { this._failRecord(job, new Error(safeMessage(error))); }
        }
        if (now - this.lastEmit >= 250) { this.lastEmit = now; this._emit(); }
    }
    dispose() {
        if (this.disposed) return; this.disposed = true; this._abort('Captura cerrada.', true);
        if (this.source && this.source.removeEventListener) { this.source.removeEventListener('webglcontextlost', this.onLost); this.source.removeEventListener('webglcontextrestored', this.onRestored); }
        if (this.document && this.document.removeEventListener) this.document.removeEventListener('visibilitychange', this.onVisibility);
        if (this.window.removeEventListener) this.window.removeEventListener('pagehide', this.onPageHide);
        this.source = null; this.listeners.clear(); this.captureListeners.clear();
    }
}
