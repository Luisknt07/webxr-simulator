// Lives outside the camera drawer so framing still works in pointer lock,
// with touch, and after the drawer has been closed to share the tab.
export default class CaptureFraming {
    constructor(toolbar) {
        this.toolbar = toolbar;
        const {window, document, controller} = toolbar;
        const root = this.root = toolbar._element('div','scene-capture-frame');
        root.hidden=true;
        root.setAttribute('role','group');
        root.setAttribute('aria-label','Encuadre de cámara');
        this.label=toolbar._element('span','scene-frame-label');
        this.label.setAttribute('role','status');
        this.review=toolbar._element('button','scene-review-take','Ver grabación');
        this.review.type='button';
        this.review.hidden=true;
        toolbar._listen(this.review,'click',()=>{
            if (this.review.hidden) return;
            this.dismiss();
            toolbar.previewButton.click();
        });
        this.confirm=toolbar._element('button','scene-frame-confirm');
        this.icon=toolbar._element('span','scene-capture-icon');
        this.icon.setAttribute('aria-hidden','true');
        this.caption=toolbar._element('span','scene-frame-caption');
        this.confirm.appendChild(this.icon);
        this.confirm.appendChild(this.caption);
        this.confirm.setAttribute('aria-keyshortcuts','Enter');
        this.cancel=toolbar._element('button','scene-frame-cancel','×');
        this.cancel.title='Cancelar';
        this.cancel.setAttribute('aria-label','Cancelar captura');
        this.confirm.type=this.cancel.type='button';
        for(const item of [this.label,this.confirm,this.cancel,this.review]) root.appendChild(item);
        for(const type of ['pointerdown','pointerup','click','keydown','keyup']) toolbar._listen(root,type,e=>e.stopPropagation());
        toolbar._listen(this.confirm,'click',()=>controller.confirmCapture());
        const cancel=()=>controller.cancel('Captura cancelada.');
        toolbar._listen(this.cancel,'click',cancel);
        if(window.addEventListener) toolbar._listen(window,'pagehide',()=>this.restoreScreen());
        if(window.addEventListener) toolbar._listen(window,'keydown',event=>{
            if(this.cleanScreen && event.key==='Escape') {
                this.restoreScreen();
                return;
            }
            if(root.hidden || event.repeat || event.defaultPrevented || event.isComposing ||
                event.ctrlKey || event.altKey || event.metaKey || event.shiftKey ||
                (!document.pointerLockElement && event.target?.closest?.('input,textarea,button,select,a,[contenteditable],dialog,[role="dialog"]'))) return;
            if(event.key==='Enter' && !this.confirm.hidden) {
                event.preventDefault();
                controller.confirmCapture();
            } else if(event.key==='Escape' && !document.pointerLockElement && !this.cancel.hidden) {
                event.preventDefault();
                cancel();
            }
        });
    }
    // OS recording cannot exclude a floating stop button. Leave a touch
    // target in the corner and keep the scene, gestures and iframe intact.
    prepareScreen(clean) {
        const {document,controller}=this.toolbar;
        controller.prepareDeviceScreen();
        this.dismiss();
        this.restoreScreen();
        if (!clean) return;
        if (!this.restoreButton) {
            const button=this.restoreButton=this.toolbar._element('button','scene-device-restore','Mostrar controles');
            button.type='button';
            button.setAttribute('aria-keyshortcuts','Escape');
            for (const type of ['pointerdown','pointerup','click']) this.toolbar._listen(button,type,event=>{
                event.stopPropagation();
                if(type==='click') this.restoreScreen();
            });
        }
        const host=document.fullscreenElement || document.body;
        host.appendChild(this.restoreButton);
        document.body.classList.add('scene-device-clean');
        this.cleanScreen=true;
    }
    restoreScreen() {
        if(!this.cleanScreen) return;
        this.cleanScreen=false;
        this.toolbar.document.body.classList.remove('scene-device-clean');
        this.restoreButton.parentNode?.removeChild(this.restoreButton);
    }
    update(state) {
        const {document}=this.toolbar;
        if(state.busy || state.xr || state.transition || this.epoch!==state.epoch) this.restoreScreen();
        if (state.busy || this.epoch!==state.epoch) this.dismiss();
        this.epoch=state.epoch;
        if (!state.framing || state.xr) {
            if (!this.toast) this.root.hidden=true;
            return;
        }
        const photo=state.captureKind==='photo', size=state.size;
        const info=photo?'Foto PNG':state.linked?(state.recordingFormat||'Vídeo')+' · YouTube por enlace':'Vídeo '+(state.recordingFormat || '')+(state.localMonitor?' · Vídeo local':'');
        const fallback=!photo && !state.isolatedTab && (state.withMenus || state.monitors);
        const canvasOnly=!photo && !state.linked && !state.localMonitor && state.canPrepareScreen && !state.canIncludeMenus && !state.withMenus && !state.monitors;
        const label=info+(canvasOnly?' · Sin YouTube':'')+(size?' · ≈ '+size.width+' × '+size.height+' px':'')+
            (fallback?' · Detén con Alt+Mayús+S o desde Cámara':'');
        const button=(photo?'Tomar foto':canvasOnly?'Grabar solo 3D':'Grabar')+(document.pointerLockElement?' · Intro':'');
        if (this.caption.textContent!==button) {
            this.caption.textContent=button;
            this.icon.className='scene-capture-icon scene-capture-icon--'+(photo?'photo':'record');
            this.confirm.setAttribute('aria-label',photo?'Tomar foto':canvasOnly?'Grabar solo 3D sin YouTube':'Iniciar grabación');
        }
        if (this.label.textContent!==label) this.label.textContent=label;
        this.confirm.hidden=!state.framing;
        this.confirm.title='También puedes pulsar Intro';
        this.cancel.hidden=false;
        this.root.dataset.phase='ready';
        this.root.dataset.kind=state.captureKind;
        this.show(document.fullscreenElement || (state.isolatedTab ? document.documentElement : document.body));
    }
    show(host) {
        if (host && this.root.parentNode!==host) host.appendChild(this.root);
        this.root.hidden=false;
    }
    notice(text,review=false) {
        const {window,document}=this.toolbar;
        if (!window.setTimeout || document.hidden) return;
        this.dismiss();
        this.confirm.hidden=this.cancel.hidden=true;
        this.review.hidden=!review;
        this.label.textContent=text;
        this.root.dataset.phase='notice';
        this.show(document.fullscreenElement || document.body);
        this.toast=window.setTimeout(()=>this.dismiss(),review?9000:4800);
    }
    dismiss() {
        if (!this.toast) return;
        this.toolbar.window.clearTimeout(this.toast);
        this.toast=null;
        this.review.hidden=true;
        this.root.hidden=true;
    }
    dispose() {
        this.restoreScreen();
        this.dismiss();
        this.root.parentNode?.removeChild(this.root);
    }
}
