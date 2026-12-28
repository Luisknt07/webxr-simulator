// The Android host sends a private port to the top-level document only.
// This channel can request a preview. Only a tap in the native bar can record.
export function connectAndroidCapture(win) {
    if (win !== win.top || !win.navigator.userAgent.includes(' SmartTwinCapture/1')) return;
    let port, timer, active = false;
    const changed = () => win.dispatchEvent(new win.Event('smarttwin-camera-change'));
    const finish = () => {
        win.clearTimeout(timer);
        active = false;
        win.document.body?.classList.remove('scene-device-clean');
        changed();
    };
    win.smartTwinCamera = {
        get ready() { return !!port && !active; },
        prepare(clean, quality) {
            if (!this.ready) throw Error('La cámara de Android aún no está disponible.');
            port.postMessage(quality === 'uhd' ? 'preview-uhd' : 'preview-hd');
            active = true;
            if (clean) win.document.body.classList.add('scene-device-clean');
            // A stale WebView must never leave the controls hidden indefinitely.
            timer = win.setTimeout(finish, 5000);
            changed();
        }
    };
    win.addEventListener('message', event => {
        if (port || event.data !== 'smarttwin-camera-v1' || !event.ports?.[0] ||
            (event.source && event.source !== win)) return;
        port = event.ports[0];
        port.onmessage = ({data}) => {
            if (data === 'preview') win.clearTimeout(timer);
            if (data === 'closed') finish();
        };
        changed();
    });
    win.addEventListener('pagehide', () => {
        port?.close();
        port = null;
        finish();
    });
}
