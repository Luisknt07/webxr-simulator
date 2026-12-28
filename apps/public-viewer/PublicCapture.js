import {SceneCaptureController, SceneCaptureToolbar} from '../../packages/scene-capture/index.js';

// A public recording owns its encoder and toolbar. The renderers belong to
// individual demos and are released, even while the recording is paused.
export default class PublicCapture {
  constructor(session) {
    this.session = session;
    this.capture = new SceneCaptureController({
      document, window, xrMirror:true,
      getCanvas: () => this.view?.ctx.renderer.domElement || null,
      getContext: () => ({
        identity: 'public-tour', active: !this.view?.ctx.publicFrameFailure,
        transition: !this.view, xr: !!this.view?.ctx.vrMode
      }),
      label: () => this.label,
      closeCamera: () => this.view?.close(),
      monitorSurface: () => this.view?.ctx.workshop?.studio.workshopBrowserSurface,
      monitorView: () => this.view?.ctx.workshop?.studio.workshop?.view,
      monitorObscured: () => this.view?.ctx.publicDialogOpen,
      drawMonitors: (...args) => this.view?.ctx.workshop?.studio.workshopBrowserSurface?.drawMonitors(...args)
    });
    this.toolbar = new SceneCaptureToolbar({controller:this.capture, document, window, onInteract:()=>this.view?.release()});
    this.off = this.capture.subscribe(state => {
      if (!this.dock || state.busy) return;
      if (!this.expiry) this.expiry = setTimeout(() => this.dispose(), 30000);
    });
    session.current = this;
  }

  attach(ctx, host, release, close) {
    clearTimeout(this.expiry);
    this.expiry = null;
    this.label = this.dock ? 'SmartTwin-recorrido' : 'SmartTwin-' + ctx.publicSceneId;
    this.view = {ctx, release, close};
    this.capture.options.graphics = ctx.graphics;
    ctx.sceneCapture = this.capture;
    this.capture.setContext({});
    if (this.toolbar.root) host.appendChild(this.toolbar.root);
    else this.toolbar.mount(host);
    this.dock?.remove();
    this.dock = null;
  }

  // Only called by same-document navigation between published scenes.
  leaveScene() {
    if (!this.view || !this.capture.getState().recording) return;
    delete this.view.ctx.sceneCapture;
    this.view = null;
    this.dock = document.createElement('aside');
    this.dock.className = 'viewer-capture-pause';
    this.dock.setAttribute('aria-label','Grabación del recorrido');
    this.dock.appendChild(this.toolbar.root);
    document.body.appendChild(this.dock);
    this.capture.setContext({});
    this.capture.options.graphics = null;
  }

  dispose() {
    clearTimeout(this.expiry);
    this.off();
    if (this.view) delete this.view.ctx.sceneCapture;
    this.view = null;
    this.toolbar.dispose();
    this.capture.dispose();
    this.dock?.remove();
    if (this.session.current === this) this.session.current = null;
  }
}
