/* Only accept a stream from this document. The picker hints cannot by
 * themselves prevent the user from selecting another tab or a window. */
export function canCaptureTab(win) {
    const devices = win.navigator?.mediaDevices;
    return typeof devices?.getDisplayMedia === 'function' &&
        typeof devices.setCaptureHandleConfig === 'function' &&
        typeof win.crypto?.randomUUID === 'function' && win.top === win;
}

export default class TabCapture {
    constructor(win, doc, onEnd) {
        this.window = win;
        this.document = doc;
        this.devices = win.navigator?.mediaDevices;
        this.onEnd = onEnd;
        this.closed = false;
    }

    async open(sound = false, isolate = false, edge = 0) {
        if (!canCaptureTab(this.window)) throw new Error('Este navegador no permite compartir la pestaña.');
        this.handle = this.window.crypto.randomUUID();
        let stream;
        try {
            this.devices.setCaptureHandleConfig({handle:this.handle, permittedOrigins:[this.window.location.origin]});
            stream = await this.devices.getDisplayMedia({
                video:{displaySurface:'browser', ...(edge ? {width:{ideal:edge},height:{ideal:edge}} : {}), frameRate:{ideal:30,max:30}}, audio:sound ? {
                    suppressLocalAudioPlayback:false,restrictOwnAudio:false,
                    echoCancellation:false,noiseSuppression:false,autoGainControl:false,channelCount:2
                } : false,
                preferCurrentTab:true, selfBrowserSurface:'include', monitorTypeSurfaces:'exclude',
                surfaceSwitching:'exclude', systemAudio:'exclude'
            });
        } catch (_) {
            throw new Error('No se compartió la pestaña. Vuelve a intentarlo y elige la pestaña del simulador.');
        }
        // The browser picker can resolve after cancellation or a scene change.
        if (this.closed) { for (const track of stream.getTracks()) track.stop(); return; }
        this.stream = stream;
        this.track = stream.getVideoTracks()[0];
        const audio = stream.getAudioTracks?.() || [];
        if (stream.getVideoTracks().length !== 1 || stream.getTracks().length !== 1 + audio.length ||
            audio.length > (sound ? 1 : 0) || !this.isCurrentTab()) {
            throw new Error('Selecciona esta misma pestaña del simulador.');
        }
        if (sound && audio[0]?.readyState !== 'live') throw Error('Activa «Compartir audio de la pestaña» o desactiva Sonido.');
        this.audioTrack = audio[0];
        this.audioTrack?.addEventListener('ended',this.onEnd);
        this.track.addEventListener('ended', this.onEnd);
        this.track.addEventListener('capturehandlechange', this.onEnd);
        const video = this.video = this.document.createElement('video');
        video.muted = true;
        video.playsInline = true;
        video.srcObject = stream;
        try { await video.play(); } catch (_) { throw new Error('No se pudo leer la pestaña compartida. Prueba otra vez.'); }
        if (isolate && !this.closed) await this._isolateScene();
    }

    // Element Capture preserves the menus, iframe pixels and scene under
    // the stop button. The toolbar mounts that button outside this subtree.
    async _isolateScene() {
        const {body, documentElement, fullscreenElement} = this.document;
        const {RestrictionTarget, innerWidth, innerHeight} = this.window;
        if (!body || !documentElement || fullscreenElement || !RestrictionTarget?.fromElement || !this.track.restrictTo) return;
        try {
            this.surface = body;
            body.classList.add('scene-capture-surface');
            const bounds = body.getBoundingClientRect();
            // Never crop a scrolled, padded or otherwise partial viewport.
            if (Math.abs(bounds.x)>1 || Math.abs(bounds.y)>1 ||
                Math.abs(bounds.width-innerWidth)>1 || Math.abs(bounds.height-innerHeight)>1) return;
            const target = await RestrictionTarget.fromElement(body);
            if (this.closed) return;
            await this.track.restrictTo(target);
            if (!this.closed) {
                this.target = target;
                this.isolated = true;
            }
        } catch (_) {
            // A full-tab stream is still valid. Keep recording controls out
            // of the shared image by using the browser title in this case.
        } finally {
            if (!this.isolated) this._releaseSurface();
        }
    }

    // Native modal dialogs and popovers are painted above the body. Switch
    // to the full tab only after the floating control has left the screen.
    watchMenus(notify) {
        if (!this.target || this.closed || this.unwatch) return;
        const doc = this.document;
        let switching = false;
        const refresh = async () => {
            if (this.closed || switching) return;
            const isolate = !doc.fullscreenElement && !doc.querySelector?.('dialog[open], :popover-open');
            if (isolate === this.isolated) return;
            switching = true;
            try {
                if (!isolate) {
                    this.isolated = false;
                    notify();
                    await new Promise(done => this.window.requestAnimationFrame(() => this.window.requestAnimationFrame(done)));
                    if (this.closed) return;
                }
                await this.track.restrictTo(isolate ? this.target : null);
                if (this.closed) return;
                this.isolated = isolate;
                notify();
            } catch (_) {
                // Never put the badge back without a confirmed restriction.
                this.unwatch?.();
                return;
            } finally { switching = false; }
            // A second dialog could have opened or closed during the handoff.
            refresh();
        };
        const observer = this.window.MutationObserver && new this.window.MutationObserver(refresh);
        observer?.observe(this.surface, {attributes:true, attributeFilter:['open'], subtree:true});
        doc.addEventListener('toggle',refresh,true);
        doc.addEventListener('fullscreenchange',refresh);
        this.unwatch = () => {
            observer?.disconnect();
            doc.removeEventListener('toggle',refresh,true);
            doc.removeEventListener('fullscreenchange',refresh);
            this.unwatch = null;
        };
        refresh();
    }

    _releaseSurface() {
        this.unwatch?.();
        this.target = null;
        this.surface?.classList.remove('scene-capture-surface');
        this.surface = null;
    }

    isCurrentTab() {
        return !this.closed && this.track?.readyState === 'live' &&
            this.track.getSettings().displaySurface === 'browser' &&
            this.track.getCaptureHandle?.()?.handle === this.handle;
    }

    close() {
        if (this.closed) return;
        this.closed = true;
        this.audioTrack?.removeEventListener('ended',this.onEnd);
        this.track?.removeEventListener('ended', this.onEnd);
        this.track?.removeEventListener('capturehandlechange', this.onEnd);
        if (this.stream) for (const track of this.stream.getTracks()) track.stop();
        this._releaseSurface();
        if (this.video) { this.video.pause(); this.video.srcObject = null; }
        if (this.handle) {
            try { this.devices.setCaptureHandleConfig({handle:'', permittedOrigins:[]}); } catch (_) { /* Page unloading. */ }
        }
    }
}
