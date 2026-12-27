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

    async open(sound = false) {
        if (!canCaptureTab(this.window)) throw new Error('La captura con menús no está disponible en este navegador. Usa Vista limpia.');
        this.handle = this.window.crypto.randomUUID();
        let stream;
        try {
            this.devices.setCaptureHandleConfig({handle:this.handle, permittedOrigins:[this.window.location.origin]});
            stream = await this.devices.getDisplayMedia({
                video:{displaySurface:'browser', frameRate:{ideal:30,max:30}}, audio:sound ? {
                    suppressLocalAudioPlayback:false,restrictOwnAudio:false,
                    echoCancellation:false,noiseSuppression:false,autoGainControl:false,channelCount:2
                } : false,
                preferCurrentTab:true, selfBrowserSurface:'include', monitorTypeSurfaces:'exclude',
                surfaceSwitching:'exclude', systemAudio:'exclude'
            });
        } catch (_) {
            throw new Error('No se compartió la pestaña. Vuelve a intentarlo o usa Vista limpia.');
        }
        // The browser picker can resolve after cancellation or a scene change.
        if (this.closed) { for (const track of stream.getTracks()) track.stop(); return; }
        this.stream = stream;
        this.track = stream.getVideoTracks()[0];
        const audio = stream.getAudioTracks?.() || [];
        if (stream.getVideoTracks().length !== 1 || stream.getTracks().length !== 1 + audio.length ||
            audio.length > (sound ? 1 : 0) || !this.isCurrentTab()) {
            throw new Error('Selecciona esta misma pestaña del simulador para incluir los menús.');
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
        if (this.video) { this.video.pause(); this.video.srcObject = null; }
        if (this.handle) {
            try { this.devices.setCaptureHandleConfig({handle:'', permittedOrigins:[]}); } catch (_) { /* Page unloading. */ }
        }
    }
}
