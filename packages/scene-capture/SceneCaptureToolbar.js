import {readReplay, replayFile, replayName, showReplay} from './SceneReplay.js';
import CaptureFraming from './CaptureFraming.js';
import SceneCaptureController from './SceneCaptureController.js';

export function captureTimer(milliseconds) {
    const seconds = Math.floor(Math.max(0, Number(milliseconds) || 0) / 1000);
    const fields = [Math.floor(seconds / 60) % 60, seconds % 60];
    if (seconds >= 3600) fields.unshift(Math.floor(seconds / 3600));
    return fields.map(n=>String(n).padStart(2,'0')).join(':');
}

/* Relative toolbar: the host owns placement and lifecycle. Its controller can be
 * shared by public, learner and author views without coupling to their menus. */
export default class SceneCaptureToolbar {
    constructor(options = {}) {
        this.options = options;
        this.document = options.document || (typeof document !== 'undefined' ? document : null);
        this.window = options.window || (this.document && this.document.defaultView) || (typeof window !== 'undefined' ? window : {});
        if (!(options.controller instanceof SceneCaptureController) && (!options.controller || !options.controller.subscribe || !options.controller.onCapture)) throw new Error('Se necesita un controlador de captura.');
        // Use device identity for copy and legacy imports only. Tab capture
        // continues to depend on the browser's recording capabilities.
        const nav=this.window.navigator;
        this.mobile=!!nav?.userAgentData?.mobile || /Android|iPhone|iPad|iPod/i.test(nav?.userAgent || '') ||
            (nav?.platform==='MacIntel' && nav.maxTouchPoints>1);
        this.controller = options.controller; this.root = null; this.listeners = []; this.url = null; this.disposed = false; this.epoch = null;
    }
    _element(tag, className, text) {
        const element = this.document.createElement(tag); if (className) element.className = className;
        if (text) element.textContent = text; return element;
    }
    _listen(node, type, callback) { node.addEventListener(type, callback); this.listeners.push(() => node.removeEventListener(type, callback)); }
    _button(label, icon) {
        const button = this._element('button', 'scene-capture-button'); button.type = 'button';
        const symbol = this._element('span', 'scene-capture-icon scene-capture-icon--' + icon); symbol.setAttribute('aria-hidden', 'true'); button.appendChild(symbol);
        const text = this._element('span', 'scene-capture-label', label); button.appendChild(text); button.captureLabel = text; return button;
    }
    _field(label, options, value) {
        const field=this._element('label','scene-capture-field',label);
        const select=this._element('select','scene-capture-quality');
        select.setAttribute('aria-label',label);
        for (const [id,title] of options) {
            const option=this._element('option','',title);
            option.value=id; select.appendChild(option);
        }
        select.value=value;
        field.appendChild(select); this.fields.appendChild(field);
        return select;
    }
    mount(host) {
        if (this.disposed) throw new Error('La barra de captura está cerrada.');
        if (this.root) return this.root;
        this.root = this._element('div', 'scene-capture-toolbar'); this.root.setAttribute('role', 'toolbar'); this.root.setAttribute('aria-label', 'Capturar vista 3D');
        this.framing=new CaptureFraming(this);
        this.kind='photo';
        this.selector=this._element('div','scene-capture-kind');
        this.selector.setAttribute('role','group');
        this.selector.setAttribute('aria-label','Tipo de captura');
        this.photoTab=this._button('Foto · PNG','photo');
        this.videoTab=this._button('Vídeo','record');
        for(const tab of [this.photoTab,this.videoTab]) {
            this.selector.appendChild(tab);
            this._listen(tab,'click',()=>{
                if(this.controller.getState().busy) return;
                this.kind=tab===this.photoTab?'photo':'video';
                this.directOnly=false;
                this.videoSource=null;
                this.error='';
                this.update(this.controller.getState());
                if (tab === this.videoTab) {
                    if (!this.recordButton.hidden) this.recordButton.scrollIntoView?.({block:'nearest'});
                }
            });
        }
        this.root.appendChild(this.selector);
        this.content=this._element('div','scene-capture-content');
        this.root.appendChild(this.content);
        this.contentLabel=this._element('span','scene-capture-heading','Contenido');
        this.content.appendChild(this.contentLabel);
        const modes = this.modes = this._element('div', 'scene-capture-mode');
        modes.setAttribute('role', 'group'); modes.setAttribute('aria-label', 'Contenido de fotos y vídeos');
        this.monitorButton = this._element('button', '', '3D + monitores');
        this.menusButton = this._element('button', '', 'Con menús');
        for (const button of [this.monitorButton, this.menusButton]) {
            button.type = 'button'; modes.appendChild(button);
            this._listen(button, 'click', () => {
                const state = this.controller.getState();
                if (state.busy || button.disabled) return;
                this.mode = button === this.monitorButton ? 'monitors' : true;
                this.previousMessage = state.message;
                this.error = ''; this.update(state);
            });
        }
        this.content.appendChild(modes);
        this.hint = this._element('span', 'scene-capture-hint'); this.content.appendChild(this.hint);
        this.clipButton=this._element('button','scene-capture-source');
        this.clipButton.type='button';
        this.clipButton.className+=' scene-clip-file';
        this.root.appendChild(this.clipButton);
        this._listen(this.clipButton,'click',()=>{
            if (this.clipButton.hidden || this.controller.getState().busy) return;
            if (this.clip) {
                this.clip=null;
                this.update(this.controller.getState());
                return;
            }
            const target=this.controller.monitorTarget?.();
            if (!target) return;
            const epoch=this.epoch, address=target.item?.url;
            const picker=this._element('input');
            picker.type='file';
            picker.accept='video/mp4,video/webm,video/quicktime';
            picker.addEventListener('change',()=>{
                const file=picker.files?.[0], state=this.controller.getState();
                if (!file || this.disposed || state.busy || this.kind!=='video') return;
                if (epoch!==state.epoch || target!==this.controller.monitorTarget?.() || target.item?.url!==address) {
                    this.error='El monitor cambió. Vuelve a elegir el vídeo.';
                } else {
                    this.clip={file,target,address};
                    this.error='';
                }
                this.update(state);
            },{once:true});
            picker.click();
        });
        this.fields=this._element('div','scene-capture-fields');
        this.root.appendChild(this.fields);
        this.photoQuality=this._field('Resolución de foto',[
            ['hd','Hasta 1080p'],['uhd','Hasta 4K'],['eight','Hasta 8K']
        ],'uhd');
        this.quality=this._field('Resolución de vídeo',[['hd','Hasta 1080p'],['uhd','Hasta 4K']],'hd');
        this.soundRow = this._element('div','scene-capture-audio');
        this.root.appendChild(this.soundRow);
        this.tabSound = true;
        const toggle = key => {
            const button = this._element('button','scene-capture-switch');
            button.type = 'button';
            this.soundRow.appendChild(button);
            this._listen(button,'click',()=>{
                if (this.controller.getState().busy) return;
                this[key] = !this[key];
                this.error = '';
                this.update(this.controller.getState());
            });
            return button;
        };
        this.soundButton = toggle('tabSound');
        this.roomButton = toggle('voices');
        this.micButton = toggle('microphone');
        this.indicator = this._element('button','scene-capture-live');
        this.indicator.type = 'button';
        this.indicator.hidden = true;
        this.indicator.title = 'Detener y guardar';
        this.indicator.textContent = 'Detener';
        this.indicator.setAttribute('aria-keyshortcuts','Alt+Shift+S');
        if (this.window.addEventListener) this._listen(this.window,'keydown',event=>{
            if (!event.altKey || !event.shiftKey || event.ctrlKey || event.metaKey ||
                event.code!=='KeyS' || event.repeat || event.defaultPrevented) return;
            const state = this.controller.getState();
            if (!state.recording || state.xr) return;
            event.preventDefault();
            this._run(()=>this.controller.stopRecording());
        });
        this.indicator.setAttribute('aria-label','Detener y guardar el vídeo');
        for (const type of ['pointerdown','pointerup','keydown','keyup']) this._listen(this.indicator,type,event=>event.stopPropagation());
        this._listen(this.indicator,'click',event=>{
            event.stopPropagation();
            this._run(()=>this.controller.stopRecording());
        });
        this.document.body?.appendChild(this.indicator);
        this.steps=this._element('span','scene-capture-steps');
        this.root.appendChild(this.steps);
        this.actions = this._element('div', 'scene-capture-actions'); this.root.appendChild(this.actions);
        this.photoButton = this._button('Preparar foto', 'photo'); this.photoButton.setAttribute('aria-label', 'Preparar foto');
        this.recordButton = this._button('Preparar vídeo', 'record'); this.recordButton.setAttribute('aria-pressed', 'false');
        this.cancelButton = this._button('Descartar', 'cancel'); this.cancelButton.setAttribute('aria-label', 'Descartar la grabación actual'); this.cancelButton.hidden = true;
        this.timer = this._element('output', 'scene-capture-timer', '00:00'); this.timer.setAttribute('aria-label', 'Duración de la grabación'); this.timer.hidden = true;
        for (const element of [this.photoButton, this.recordButton, this.timer, this.cancelButton]) this.actions.appendChild(element);
        this.sourceButton=this._element('button','scene-capture-source');
        this.sourceButton.type='button';
        this._listen(this.sourceButton,'click',()=>{
            const state=this.controller.getState();
            if (state.busy || this.sourceButton.hidden) return;
            if (this.kind==='photo') this.directOnly=!this.directOnly;
            else {
                this.videoSource=this.linked ? 'canvas' : 'link';
                this.previousMessage=state.message;
            }
            this.error='';
            this.update(state);
        });
        this.root.appendChild(this.sourceButton);
        this.downloadLink = this._element('a', 'scene-capture-download'); this.downloadLink.hidden = true; this.downloadLink.setAttribute('aria-label', 'Descargar la última captura');
        this.previewButton=this._element('button','scene-capture-button scene-capture-preview','Ver grabación');
        this.openButton=this._element('button','scene-capture-source scene-open-replay','Abrir vídeo o convertir .strec');
        this.previewButton.type=this.openButton.type='button';
        this._listen(this.previewButton,'click',()=>{
            if (!this.previewButton.hidden && this.saved) this._run(()=>this._preview(this.saved));
        });
        this._listen(this.openButton,'click',()=>{
            if (this.openButton.hidden || this.controller.getState().busy) return;
            const input=this._element('input'), epoch=this.epoch;
            input.type='file';
            input.accept='.mp4,.webm,.strec,video/mp4,video/webm';
            input.addEventListener('change',()=>{
                if (input.files?.[0]) this._run(async()=>{
                    const result=await readReplay(input.files[0]);
                    if (!this.disposed && this.epoch===epoch && !this.controller.getState().busy) this._preview(result);
                });
            },{once:true});
            input.click();
        });
        this.root.appendChild(this.previewButton);
        this.root.appendChild(this.downloadLink);
        if (this.mobile) this.root.appendChild(this.openButton);
        this.status = this._element('span', 'scene-capture-status'); this.status.setAttribute('role', 'status'); this.status.setAttribute('aria-live', 'polite'); this.status.setAttribute('aria-atomic', 'true'); this.root.appendChild(this.status);
        // Keep keyboard and pointer actions local to prevent shortcuts from moving
        // a vehicle; the native button activation/focus behavior stays intact.
        for (const type of ['pointerdown', 'pointerup', 'click', 'keydown', 'keyup']) this._listen(this.root, type, event => event.stopPropagation());
        this._listen(this.root, 'pointerdown', () => this._interact());
        this._listen(this.root, 'keydown', event => { if (event.key === 'Enter' || event.key === ' ') this._interact(); });
        this._listen(this.photoButton, 'click', () => this._run(() => this.deviceScreen && !this.directOnly
            ? this.framing.prepareScreen(this.mode==='monitors')
            : this.controller.capturePhoto(this.mode,{manual:true,quality:this.photoQuality.value})));
        this._listen(this.recordButton, 'click', () => {
            const state = this.controller.getState();
            if (this.recordButton.disabled || (this.deviceScreen && this.recordButton.hidden)) return;
            const mode = this.deviceScreen ? false : this.mode;
            const clip = this.deviceScreen && this.clip;
            if (clip && !state.busy && (clip.target!==this.controller.monitorTarget?.() || clip.address!==clip.target.item?.url)) {
                this.error='El monitor cambió. Vuelve a elegir el vídeo.';
                this.update(state);
                return;
            }
            this._run(() => state.recording || state.preparing ? this.controller.stopRecording() : this.controller.startRecording(this.quality.value, mode, {
                tabSound:!!mode && this.tabSound, voices:!mode && !!this.voices, microphone:!!this.microphone,
                ...(clip ? {monitorSound:this.tabSound} : {})
            },clip ? {manual:true,clip:{file:clip.file,target:clip.target}} : this.linked ? {manual:true,replay:true} : {manual:true}));
        });
        this._listen(this.cancelButton, 'click', () => { this._interact(); this.controller.cancel('Captura descartada.'); });
        this._listen(this.downloadLink, 'click', () => this._interact());
        host.appendChild(this.root);
        this.unsubscribe = this.controller.subscribe(state => this.update(state));
        this.unsubscribeCapture = this.controller.onCapture(result => this._offerCapture(result));
        return this.root;
    }
    _interact() { if (!this.disposed && this.options.onInteract) { try { this.options.onInteract(); } catch (_) {} } }
    async _run(action) {
        if (this.disposed) return; this._interact(); this.error = ''; this.previousMessage = '';
        try { await action(); } catch (error) {
            if (this.disposed || (error && error.name === 'AbortError')) return;
            // Controlled errors originate from the capture adapter, never source
            // markup. DOM text is used even for hostile injected test messages.
            this.error = String(error && error.message || 'No se pudo completar la captura.').slice(0, 180);
            this.update(this.controller.getState());
            this.framing.notice(this.error);
        }
    }
    _recordingTitle(label) {
        if (label) {
            if (!this.captureTitle || this.document.title !== this.captureTitle) this.originalTitle = this.document.title;
            this.captureTitle = '🔴 ' + label + ' · Detener con Alt+Mayús+S · ' + this.originalTitle;
            if (this.document.title !== this.captureTitle) this.document.title = this.captureTitle;
        } else if (this.captureTitle) {
            if (this.document.title === this.captureTitle) this.document.title = this.originalTitle;
            this.captureTitle = null;
        }
    }
    update(state) {
        if (!this.root || this.disposed) return;
        if (this.epoch !== state.epoch) { this._clearDownload(); this.error = ''; this.epoch = state.epoch; this.mode = false; this.directOnly=false; this.videoSource=null; this.microphone = this.voices = false;
            if (!state.busy && !state.blockedReason) this.previousMessage = state.message; }
        const photo = this.kind === 'photo';
        const device=this.deviceScreen=!!state.canPrepareScreen && !state.xr && !state.canIncludeMenus && !state.busy;
        const deviceVideo=device && !photo;
        const devicePhoto=device && photo && !this.directOnly;
        const target=deviceVideo && this.controller.monitorTarget?.();
        // Keep the user's file across takes, never attach it to a different monitor.
        if (this.clip && !state.busy && (!deviceVideo || this.clip.target!==target || this.clip.address!==target?.item?.url)) this.clip=null;
        const clip=deviceVideo && this.clip;
        this.linked=!!(target && !clip && this.videoSource!=='canvas' && state.canRecord);
        this.clipButton.hidden=!target || !state.canRecord;
        const clipLabel=clip?'Quitar archivo del monitor':'Usar archivo original para incluir el vídeo';
        if (this.clipButton.textContent!==clipLabel) this.clipButton.textContent=clipLabel;
        const modesAvailable=devicePhoto || state.canIncludeMenus;
        if (state.busy) this.mode = state.monitors ? 'monitors' : !!state.withMenus;
        else if (!modesAvailable) this.mode = false;
        else if (!this.mode || (!device && !state.canComposite)) this.mode = device || state.canComposite ? 'monitors' : true;
        this.monitorButton.hidden = !device && !state.canComposite;
        this.monitorButton.disabled = this.menusButton.disabled = !!state.busy || !modesAvailable;
        this.monitorButton.setAttribute('aria-pressed', String(this.mode === 'monitors'));
        this.menusButton.setAttribute('aria-pressed',String(this.mode===true));
        this.modes.hidden = !!clip || !modesAvailable || state.busy;
        const tabMode = !device && this.mode;
        this.sourceButton.hidden=photo ? !device : !target || !!clip || !state.canRecord;
        const sourceLabel=photo ? (devicePhoto?'Usar la cámara 3D sin vídeos web':'Volver a la captura de pantalla')
            : this.linked ? 'Grabar solo la escena 3D' : 'Incluir el enlace de YouTube en la repetición';
        if(this.sourceButton.textContent!==sourceLabel) this.sourceButton.textContent=sourceLabel;
        if(this.inRoom!==state.inRoom && !state.busy){
            this.inRoom=state.inRoom;
            this.voices=this.microphone=false;
        }
        this.framing.update(state);
        this.contentLabel.hidden = this.modes.hidden;
        const heading=devicePhoto ? 'Captura del dispositivo' : 'Contenido';
        if(this.contentLabel.textContent!==heading) this.contentLabel.textContent=heading;
        this.selector.hidden = this.steps.hidden = !!state.busy;
        this.fields.hidden = devicePhoto || !!state.busy || (!photo && !state.canRecord);
        const photoLabel=devicePhoto?'Foto':'Foto · PNG';
        if(this.photoTab.captureLabel.textContent!==photoLabel) this.photoTab.captureLabel.textContent=photoLabel;
        this.photoTab.setAttribute('aria-pressed',String(photo));
        this.videoTab.setAttribute('aria-pressed',String(!photo));
        const videoLabel = 'Vídeo' + (state.canRecord && state.recordingFormat ? ' · ' + state.recordingFormat : '');
        if (this.videoTab.captureLabel.textContent !== videoLabel) this.videoTab.captureLabel.textContent = videoLabel;
        this.photoQuality.parentNode.hidden = !photo;
        this.micButton.hidden = !state.inRoom && !state.canNarrate;
        this.soundRow.hidden = photo || !!state.busy || !state.canRecord || (!tabMode && !clip && !state.inRoom && !state.canNarrate);
        this.soundButton.hidden = !tabMode && !clip;
        this.roomButton.hidden = !!tabMode || !state.inRoom;
        for(const [button,value,label] of [[this.soundButton,this.tabSound,'Sonido'],[this.roomButton,this.voices,'Sala'],[this.micButton,this.microphone,'Mi voz']]){
            button.setAttribute('aria-pressed',String(!!value));
            if (button.textContent!==label) button.textContent=label;
        }
        const mobileLimit=this.mobile && deviceVideo && !clip;
        const hint = clip ? 'Monitor · '+clip.file.name.slice(0,58)+' · Solo en este dispositivo.'
            : mobileLimit ? 'La grabación 3D no incluye YouTube ni su audio. Para capturarlos, prueba el grabador de pantalla del celular con el audio interno activado.'
            : this.linked ? 'La galería reproduce la escena 3D. Abre el mismo vídeo aquí para ver YouTube con Internet.'
            : devicePhoto ? (this.mode==='monitors'
            ? 'Sin menús. Toca la esquina superior derecha para recuperarlos.'
            : 'La pantalla conservará los controles y los menús que abras.')
            : !this.mode ? 'Solo escena 3D. Los vídeos web quedan fuera.'
            : this.mode === true ? 'Todo lo visible, incluidos los menús. La pestaña limita la resolución.'
            : 'Escena 3D sin menús. Los monitores conservan el detalle de la pestaña.';
        this.hint.hidden = !!state.busy;
        const note = !photo && state.inRoom ? hint + ' Avisa a los participantes antes de grabar.' : hint;
        if (this.hint.textContent !== note) this.hint.textContent = note;
        const share = tabMode ? 'Comparte esta pestaña' + (!photo && this.tabSound ? ' con audio. ' : '. ') : '';
        const steps = clip ? 'El vídeo empezará al pulsar Grabar. Al detenerlo volverá el reproductor de YouTube.'
            : mobileLimit && this.linked ? 'Con Internet, puedes volver a ver YouTube al abrir la grabación aquí.'
            : this.linked ? 'Para incluir el monitor y su audio en la galería, elige el archivo original.'
            : devicePhoto ? 'Prepara la vista y haz una captura de pantalla con los botones de tu dispositivo.'
            : share + (photo ? 'Encuadra y pulsa el icono de cámara.' : 'Pulsa Grabar cuando estés listo y Detener para guardar.');
        if (this.steps.textContent !== steps) this.steps.textContent = steps;
        const recording = !!state.recording, preparing = !!state.preparing, stopping = state.phase === 'stopping', active = recording || preparing || stopping;
        const inTab = state.withMenus || state.monitors;
        const full = this.document.fullscreenElement;
        const titleOnly = inTab && (!state.isolatedTab || (full && full !== this.document.documentElement));
        const time = (state.paused ? 'Pausa · ' : '') + captureTimer(state.elapsedMs);
        this._recordingTitle(recording && titleOnly ? time : '');
        this.indicator.hidden = !recording || !!state.xr || !!titleOnly || (!!state.transition && !!this.root.closest?.('.viewer-capture-pause'));
        if (recording && !this.indicator.hidden) {
            const host = state.isolatedTab ? this.document.documentElement : full || this.document.body;
            if (host && this.indicator.parentNode!==host) host.appendChild(this.indicator);
            this.indicator.dataset.signal = String(!!state.signal);
            this.indicator.dataset.audio = String(!!state.audio);
            const label = state.paused ? 'Detener · En pausa' : 'Detener';
            if (this.indicator.textContent !== label) this.indicator.textContent = label;
            this.indicator.title = time + ' · ' + (state.bytes/1048576).toFixed(1) + ' MiB · ' + (state.audio ? state.signal ? 'Audio detectado' : 'Sin señal en este momento' : 'Sin audio') + ' · Detener y guardar (Alt+Mayús+S)';
        }
        this.root.dataset.state = state.phase; this.root.dataset.recording = String(recording);
        this.photoButton.disabled = !state.canPhoto;
        this.photoButton.hidden = active || !photo;
        this.photoButton.title = state.blockedReason || (this.mode === 'monitors' ? 'Guardar la escena con los monitores visibles.' : this.mode ? 'Guardar PNG de la pestaña con los menús visibles.' : 'Guardar PNG de la vista 3D sin menús ni controles.');
        this.photoButton.captureLabel.textContent = state.framing ? 'Encuadrando…' : state.photoPending ? 'Preparando…' : 'Preparar foto';
        this.recordButton.hidden = !active && photo;
        this.actions.hidden = this.recordButton.hidden && this.photoButton.hidden && !state.photoPending;
        this.recordButton.disabled = stopping || (!active && !state.canRecord);
        this.quality.hidden = active || !state.canRecord;
        this.quality.parentNode.hidden = photo || this.quality.hidden;
        this.recordButton.captureLabel.textContent = stopping ? 'Guardando…' : preparing ? 'Cancelar preparación' : recording ? 'Detener' : clip ? 'Preparar vídeo 3D' : this.linked ? 'Preparar recorrido' : deviceVideo ? 'Grabar solo 3D' : 'Grabar vídeo';
        this.recordButton.setAttribute('aria-label', recording ? 'Detener grabación del escenario' : this.recordButton.captureLabel.textContent);
        this.recordButton.setAttribute('aria-pressed', String(recording));
        this.recordButton.title = this.linked ? 'Grabar recorrido con enlace de YouTube' : clip ? 'Grabar el monitor con tu archivo local' : preparing ? 'Cancelar antes de grabar.' : active ? 'Finalizar y descargar el vídeo.' : state.recordingReason || (tabMode === 'monitors' ? '3D con monitores.' : tabMode ? 'Pestaña con menús.' : 'Vista 3D sin vídeos web.') + ' Confirma el encuadre con Grabar. Pulsa Detener para guardar.';
        const photoIcon='scene-capture-icon scene-capture-icon--'+(devicePhoto?'screen':'photo');
        if (this.photoButton.firstElementChild.className!==photoIcon) this.photoButton.firstElementChild.className=photoIcon;
        if (devicePhoto) {
            this.photoButton.disabled=!!state.blockedReason;
            this.photoButton.captureLabel.textContent='Preparar pantalla';
            this.photoButton.title=state.blockedReason || 'Cierra el panel para usar la captura del dispositivo.';
        }
        this.photoButton.setAttribute('aria-label',this.photoButton.captureLabel.textContent);
        this.timer.hidden = !recording && !stopping; this.timer.textContent = captureTimer(state.elapsedMs);
        this.cancelButton.hidden = !recording && !state.photoPending;
        this.cancelButton.captureLabel.textContent = state.photoPending ? 'Cancelar' : 'Descartar';
        this.cancelButton.setAttribute('aria-label', state.photoPending ? 'Cancelar la foto' : 'Descartar la grabación actual');
        this.cancelButton.disabled = stopping;
        const text = this.error || (devicePhoto ? state.blockedReason || '' : (state.transition && state.message) || state.blockedReason || ((state.message !== this.previousMessage || state.lastCapture) && state.message) || state.recordingReason || '');
        if (this.status.textContent !== text) this.status.textContent = text;
        this.downloadLink.hidden = !this.url || state.busy;
        this.previewButton.hidden = !this.saved || !!state.busy || photo || !!state.xr;
        this.openButton.hidden = !this.mobile || photo || !!state.busy || !!state.xr;
        if (state.busy || state.xr) this.closePreview?.();
        this.status.hidden = !text; this.status.title = text;
        this.root.dataset.error = String(!!this.error);
    }
    _preview(result) {
        this.closePreview?.();
        this.framing.dismiss();
        this.controller.pauseMonitor?.();
        this.closePreview=showReplay(this.document,result,()=>{this.closePreview=null;},result===this.saved ? this.url : null);
    }
    _clearDownload() {
        this.closePreview?.();
        this.saved=null;
        const URL = this.window.URL;
        if (this.url && URL && URL.revokeObjectURL) URL.revokeObjectURL(this.url);
        this.url = null;
        if (this.downloadLink) { this.downloadLink.hidden = true; this.downloadLink.removeAttribute('href'); this.downloadLink.removeAttribute('download'); this.downloadLink.textContent = ''; }
    }
    _offerCapture(result) {
        if (this.disposed || !this.root || !result || !result.blob) return;
        const state = this.controller.getState(); if (state.epoch !== this.epoch || (state.blockedReason && !state.transition && !this.document.hidden)) return;
        this._clearDownload(); const URL = this.window.URL;
        if (!URL || !URL.createObjectURL) { this.error = 'La captura está lista, pero este navegador no permite descargarla.'; this.update(state); return; }
        try {
            const linked=!!result.replay;
            const data=linked?replayFile(result):result.blob;
            this.url = URL.createObjectURL(data);
            this.downloadLink.href = this.url;
            this.downloadLink.download = linked ? replayName(result.filename,data.type) : result.filename;
            if (result.kind==='video') this.saved=result;
            const format = /^video\/mp4/i.test(linked ? data.type : result.mimeType) ? 'MP4' : linked ? 'WebM' : 'vídeo';
            this.downloadLink.textContent = linked ? 'Guardar ' + format : result.kind !== 'video' ? 'Descargar foto'
                : state.canPrepareScreen && !state.canIncludeMenus ? 'Descargar último ' + format + ' 3D'
                : 'Descargar ' + format;
            this.downloadLink.setAttribute('aria-label', this.downloadLink.textContent + ' · ' + result.width + ' por ' + result.height + ' píxeles');
            this.downloadLink.hidden = false;
            // Some mobile browsers require another gesture after asynchronous
            // encoding. Keep the real download link visible in every case.
            if (!this.document.hidden) this.downloadLink.click();
            const review=result.kind==='video' && !state.xr && !state.transition && state.canPrepareScreen && !state.canIncludeMenus;
            const notice=linked?format+' listo · YouTube en SmartTwin':result.noMonitor?'Solo 3D · Monitor fuera del encuadre'
                :(result.kind==='video'?'Vídeo':'Foto PNG')+' · '+result.width+' × '+result.height+' px';
            this.framing.notice(notice,review);
        } catch (_) { this.error = 'No se pudo descargar automáticamente. Usa el enlace de descarga.'; this.update(state); }
    }
    dispose() {
        if (this.disposed) return; this.disposed = true; this.clip=null;
        if (this.unsubscribe) this.unsubscribe(); if (this.unsubscribeCapture) this.unsubscribeCapture();
        for (const remove of this.listeners) remove(); this.listeners = []; this._clearDownload();
        this._recordingTitle('');
        this.framing?.dispose();
        this.indicator?.parentNode?.removeChild(this.indicator);
        if (this.root && this.root.parentNode) this.root.parentNode.removeChild(this.root); this.root = null;
    }
}
