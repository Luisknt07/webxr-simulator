import test from 'node:test';
import assert from 'node:assert/strict';
import SceneCaptureToolbar, {captureTimer} from '../SceneCaptureToolbar.js';
import {readFileSync} from 'node:fs';

class Element {
    constructor(tag, document) { this.tagName=tag; this.ownerDocument=document; this.children=[]; this.parentNode=null; this.handlers=new Map(); this.attributes=new Map(); this.dataset={}; this.hidden=false; this.disabled=false; this._text=''; this.clicks=0; }
    set innerHTML(_) { throw new Error('Capture controls must use safe DOM text.'); }
    set textContent(value) { this._text=String(value); for(const child of this.children)child.parentNode=null; this.children=[]; }
    get firstElementChild() { return this.children[0]; }
    get textContent() { return this._text+this.children.map(row=>row.textContent).join(''); }
    appendChild(node) { node.parentNode=this; this.children.push(node); return node; }
    insertBefore(node,before) {
        node.parentNode?.removeChild(node);
        if (before===null) return this.appendChild(node);
        const index=this.children.indexOf(before);
        assert(index>=0);
        this.children.splice(index,0,node);node.parentNode=this;return node;
    }
    removeChild(node) { this.children=this.children.filter(row=>row!==node); node.parentNode=null; }
    setAttribute(name,value) { this.attributes.set(name,String(value)); }
    getAttribute(name) { return this.attributes.get(name); }
    removeAttribute(name) { this.attributes.delete(name); if(name==='href'||name==='download')delete this[name]; }
    addEventListener(type,callback) { const rows=this.handlers.get(type)||[]; rows.push(callback); this.handlers.set(type,rows); }
    removeEventListener(type,callback) { this.handlers.set(type,(this.handlers.get(type)||[]).filter(row=>row!==callback)); }
    fire(type, properties={}) {
        const event={target:this,stopped:false,defaultPrevented:false,stopPropagation(){this.stopped=true;},preventDefault(){this.defaultPrevented=true;},...properties};
        for(let node=this;node;node=node.parentNode) { for(const fn of [...node.handlers.get(type)||[]])fn(event); if(event.stopped)break; }
        return event;
    }
    click() { this.clicks++; if(!this.disabled)this.fire('click'); }
}
const walk=node=>[node,...node.children.flatMap(walk)];
const flush=()=>new Promise(resolve=>setImmediate(resolve));
function fixture(navigator={}) {
    const document={createElement:tag=>new Element(tag,document)},host=document.createElement('div'),urls=[],revoked=[],subscribers=new Set(),captureListeners=new Set(),calls=[];
    let state={phase:'idle',busy:false,canPhoto:true,canRecord:true,photoPending:false,recording:false,preparing:false,elapsedMs:0,blockedReason:'',recordingReason:'',message:'',epoch:0,recordingFormat:'MP4'};
    const emit=patch=>{state={...state,...patch}; for(const fn of subscribers)fn(state);};
    const result={kind:'photo',blob:new Blob(['frame'],{type:'image/png'}),filename:'smarttwin-escenario.png',width:1600,height:1000};
    const controller={getState:()=>state,subscribe(fn){subscribers.add(fn);fn(state);return()=>subscribers.delete(fn);},onCapture(fn){captureListeners.add(fn);return()=>captureListeners.delete(fn);},
        capturePhoto(){calls.push('photo');emit({photoPending:true,canPhoto:false});return Promise.resolve(result);},startRecording(){calls.push('start');emit({phase:'recording',recording:true,canRecord:false});return Promise.resolve();},stopRecording(){calls.push('stop');emit({phase:'stopping',recording:false});return Promise.resolve(result);},cancel(){calls.push('cancel');emit({phase:'idle',recording:false,preparing:false,canRecord:true,epoch:state.epoch+1});},dispose(){calls.push('dispose-controller');}};
    const window={navigator,URL:{createObjectURL(blob){assert(blob instanceof Blob);const url='blob:test-'+urls.length;urls.push(url);return url;},revokeObjectURL(url){revoked.push(url);}}};
    Object.setPrototypeOf(window,new Element('window',document));
    const toolbar=new SceneCaptureToolbar({document,window,controller,onInteract:()=>calls.push('interact')}); toolbar.mount(host);
    return {document,window,host,toolbar,controller,emit,state:()=>state,urls,revoked,calls,subscribers,captureListeners,result,publish:value=>{for(const fn of captureListeners)fn(value);}};
}

test('capture UI is compact, local, accessible and renders no media/device/upload elements',()=>{
    const f=fixture(),all=walk(f.host);
    assert.equal(f.toolbar.quality.value,'hd');assert.equal(f.toolbar.quality.hidden,false);
    assert.equal(f.toolbar.root.getAttribute('role'),'toolbar'); assert.equal(f.toolbar.root.getAttribute('aria-label'),'Capturar vista 3D');
    assert.equal(f.toolbar.photoButton.getAttribute('aria-label'),'Preparar foto'); assert.equal(f.toolbar.recordButton.getAttribute('aria-pressed'),'false');
    assert.equal(f.toolbar.cancelButton.hidden,true); assert.equal(f.toolbar.timer.hidden,true); assert.equal(f.toolbar.downloadLink.hidden,true);
    assert.equal(all.some(node=>['iframe','audio','video','input','script'].includes(node.tagName)),false); assert.equal(f.calls.length,0); f.toolbar.dispose();
});

test('photo, start/stop and discard actions stay inside the toolbar without preventing native activation',async()=>{
    const f=fixture(); let leaked=0; f.host.addEventListener('keydown',()=>leaked++); f.host.addEventListener('click',()=>leaked++);
    const event=f.toolbar.photoButton.fire('keydown',{key:' '}); assert.equal(event.defaultPrevented,false); assert.equal(leaked,0);
    f.toolbar.photoButton.click(); await flush(); assert(f.calls.includes('photo')); assert.equal(f.toolbar.photoButton.captureLabel.textContent,'Preparando…'); assert(f.toolbar.photoButton.disabled);
    f.emit({photoPending:false,canPhoto:true}); f.toolbar.videoTab.click(); f.toolbar.recordButton.click(); await flush(); assert.equal(f.toolbar.recordButton.captureLabel.textContent,'Detener'); assert.equal(f.toolbar.recordButton.getAttribute('aria-pressed'),'true');
    f.emit({elapsedMs:65200}); assert.equal(f.toolbar.timer.textContent,'01:05'); assert.equal(f.toolbar.cancelButton.hidden,false); assert.equal(f.toolbar.quality.hidden,true);
    f.toolbar.recordButton.click(); await flush(); assert(f.calls.includes('stop')); assert.equal(f.toolbar.recordButton.captureLabel.textContent,'Guardando…'); assert(f.toolbar.recordButton.disabled);
    f.emit({phase:'recording',recording:true}); f.toolbar.cancelButton.click(); assert(f.calls.includes('cancel')); assert.equal(f.toolbar.timer.hidden,true); assert.equal(leaked,0); f.toolbar.dispose();
});

test('valid captures download locally and retain a manual link with bounded object URL lifetime',()=>{
    const f=fixture(); f.publish(f.result);
    assert.equal(f.toolbar.downloadLink.hidden,false); assert.equal(f.toolbar.downloadLink.href,'blob:test-0'); assert.equal(f.toolbar.downloadLink.download,'smarttwin-escenario.png'); assert.equal(f.toolbar.downloadLink.clicks,1);
    assert.equal(f.toolbar.downloadLink.textContent,'Descargar foto'); assert.match(f.toolbar.downloadLink.getAttribute('aria-label'),/1600 por 1000/);
    f.publish({...f.result,kind:'video',filename:'video.webm'}); assert.deepEqual(f.revoked,['blob:test-0']); assert.equal(f.toolbar.downloadLink.textContent,'Descargar vídeo');
    assert.equal(f.toolbar.recordButton.captureLabel.textContent,'Grabar vídeo');
    f.publish({...f.result,kind:'video',mimeType:'video/mp4;codecs=avc1',filename:'video.mp4'});
    assert.equal(f.toolbar.downloadLink.textContent,'Descargar MP4');
    f.emit({epoch:1,message:'Proyecto cambiado.'}); assert.deepEqual(f.revoked,['blob:test-0','blob:test-1','blob:test-2']); assert.equal(f.toolbar.downloadLink.hidden,true); assert.equal(f.toolbar.downloadLink.href,undefined);
    f.publish(f.result); f.toolbar.dispose(); assert.deepEqual(f.revoked,['blob:test-0','blob:test-1','blob:test-2','blob:test-3']);
});

test('unsupported video still allows photos; XR disables both and explains the actual limitation',()=>{
    const f=fixture(); f.emit({canRecord:false,recordingReason:'Vídeo no disponible en este navegador. Puedes guardar una foto.'});
    assert.equal(f.toolbar.photoButton.disabled,false); assert.equal(f.toolbar.recordButton.disabled,true); assert.match(f.toolbar.status.textContent,/Puedes guardar una foto/);
    f.emit({canPhoto:false,epoch:1,blockedReason:'Sal de RV para capturar la vista de escritorio.'});
    assert.equal(f.toolbar.photoButton.disabled,true); assert.equal(f.toolbar.recordButton.disabled,true); assert.match(f.toolbar.status.textContent,/Sal de RV/); assert.equal(f.urls.length,0); f.toolbar.dispose();
});

test('tab-hidden completion keeps a local manual link instead of losing or auto-downloading the valid clip',()=>{
    const f=fixture(); f.document.hidden=true; f.emit({blockedReason:'Vuelve a esta página para capturar.'});
    f.publish({...f.result,kind:'video',filename:'video.webm'});
    assert.equal(f.toolbar.downloadLink.hidden,false); assert.equal(f.toolbar.downloadLink.clicks,0); assert.equal(f.toolbar.downloadLink.href,'blob:test-0');
    f.document.hidden=false; f.emit({blockedReason:''}); f.toolbar.downloadLink.click(); assert.equal(f.toolbar.downloadLink.clicks,1); f.toolbar.dispose();
});

test('capture errors are safe text and disposed buttons/callbacks cannot download or touch shared controller',async()=>{
    const f=fixture(); f.controller.capturePhoto=()=>Promise.reject(new Error('<img src=x onerror=steal()>'));
    f.toolbar.photoButton.click(); await flush(); assert.equal(f.toolbar.status.textContent,'<img src=x onerror=steal()>'); assert.equal(walk(f.host).some(node=>node.tagName==='img'),false);
    const oldButton=f.toolbar.photoButton,oldRoot=f.toolbar.root,oldCalls=f.calls.length; f.toolbar.dispose(); oldButton.click(); f.publish(f.result); await flush();
    assert.equal(f.calls.length,oldCalls); assert.equal(f.calls.includes('dispose-controller'),false); assert.equal(f.host.children.length,0); assert.equal(f.urls.length,0); assert.equal(f.subscribers.size,0); assert.equal(f.captureListeners.size,0);
    assert.equal(walk(oldRoot).reduce((sum,node)=>sum+[...node.handlers.values()].reduce((total,rows)=>total+rows.length,0),0),0);
});

test('cancelled capture promises never display an error; missing local-download support is honest',async()=>{
    const f=fixture(); f.controller.capturePhoto=()=>Promise.reject(Object.assign(new Error('Private scene revoked'),{name:'AbortError'})); f.toolbar.photoButton.click(); await flush(); assert.equal(f.toolbar.error,'');
    delete f.window.URL.createObjectURL; f.publish(f.result); assert.match(f.toolbar.status.textContent,/no permite descargar/); assert.equal(f.toolbar.downloadLink.hidden,true); f.toolbar.dispose();
});

test('only the recording and framing controls float above the mobile controls',()=>{
    assert.equal(captureTimer(-10),'00:00'); assert.equal(captureTimer(120000),'02:00'); assert.equal(captureTimer(3661000),'01:01:01');
    const css=readFileSync(new URL('../scene-capture.css',import.meta.url),'utf8');
    assert.match(css,/body\.scene-device-clean [^{]*#navigation-hint[^{]*\.studio-monitor-walk[^{]*\{display:none/);
    assert.match(css,/\.scene-device-restore\{position:fixed;[^}]*opacity:0;/);
    assert.match(css,/min-height:44px/); assert.match(css,/prefers-reduced-motion/); assert.match(css,/\.scene-capture-toolbar \[hidden\]/); assert.match(css,/\.scene-capture-live\{position:fixed/); assert.doesNotMatch(css.replace(/\.(scene-capture-live|scene-recording-notice|scene-capture-frame|scene-device-restore)\{[^}]*\}/g,''),/position:fixed|\bbody\s*\{|\bhtml\s*\{/);
});

test('the camera has distinct photo and video settings and waits for a second action in the scene',()=>{
    const f=fixture(), t=f.toolbar, requests=[];
    f.document.body=f.document.createElement('body');
    f.controller.capturePhoto=(...args)=>requests.push(args);
    f.controller.startRecording=(...args)=>requests.push(args);
    f.controller.confirmCapture=()=>f.calls.push('confirmed');
    f.emit({canIncludeMenus:true,canComposite:true});
    assert.equal(t.photoQuality.value,'uhd');assert(t.quality.parentNode.hidden);assert(t.soundRow.hidden);
    t.photoQuality.value='eight';t.photoButton.click();
    t.videoTab.click();assert(t.photoQuality.parentNode.hidden);assert(!t.soundRow.hidden);
    assert(!walk(t.root).some(el=>el.getAttribute('aria-label')==='Temporizador'));
    t.recordButton.click();
    assert.deepEqual(requests[0],['monitors',{manual:true,quality:'eight'}]);
    assert.equal(requests[1][0],'hd');assert.deepEqual(requests[1][3],{manual:true});
    f.emit({framing:true,photoPending:true,captureKind:'photo',busy:true});
    assert.match(t.framing.icon.className,/icon--photo/);
    assert.equal(t.framing.confirm.textContent,'Tomar foto');
    f.emit({framing:true,photoPending:false,preparing:true,captureKind:'video',busy:true});
    assert(!t.framing.root.hidden);assert.equal(t.framing.confirm.getAttribute('aria-label'),'Iniciar grabación');
    assert.match(t.framing.icon.className,/icon--record/);assert.equal(t.framing.confirm.textContent,'Grabar');
    assert(t.indicator.hidden);assert(t.timer.hidden);assert(!f.calls.includes('confirmed'));
    t.framing.confirm.click();assert(f.calls.includes('confirmed'));
    f.emit({framing:false});assert(t.framing.root.hidden);
    t.dispose();assert(!f.document.body.children.length);
});

test('desktop video offers regular recording without legacy file conversion, even on a touch PC',()=>{
    for (const canIncludeMenus of [true,false]) {
        const f=fixture({userAgent:'Windows NT',maxTouchPoints:10}), t=f.toolbar;
        f.emit({canPrepareScreen:true,canIncludeMenus,canComposite:true});
        t.videoTab.click();
        assert(!walk(t.root).includes(t.openButton) && t.openButton.hidden);
        assert.doesNotMatch(t.root.textContent,/strec|grabador de pantalla del celular/i);
        assert(!t.recordButton.hidden && !t.recordButton.disabled);
        if (canIncludeMenus) assert(!t.modes.hidden && !t.monitorButton.hidden);
        t.dispose();
    }
});

test('mobile screen recorder advice only applies to video without tab capture',()=>{
    for (const nav of [{platform:'MacIntel',maxTouchPoints:5},{userAgentData:{mobile:true}}]) {
        const f=fixture(nav), t=f.toolbar;
        f.emit({canPrepareScreen:true,canIncludeMenus:false});
        t.photoTab.click();
        assert.doesNotMatch(t.hint.textContent,/grabador de pantalla/);
        t.videoTab.click();
        assert.match(t.hint.textContent,/grabador de pantalla del celular/);
        f.emit({canIncludeMenus:true,canComposite:true});
        assert.doesNotMatch(t.hint.textContent,/grabador de pantalla/);
        f.emit({xr:true,canIncludeMenus:false});
        assert(t.openButton.hidden);
        assert.doesNotMatch(t.hint.textContent,/grabador de pantalla/);
        t.dispose();
    }
});

test('phone photo controls can hide and restore menus, video never opens a system recording guide',()=>{
    const f=fixture(), t=f.toolbar, body=f.document.body=f.document.createElement('body'), classes=new Set();
    body.classList={add:k=>classes.add(k),remove:k=>classes.delete(k)};
    f.controller.prepareDeviceScreen=()=>f.calls.push('prepare');
    f.emit({canPrepareScreen:true,canIncludeMenus:false,canComposite:true});
    assert(!t.modes.hidden && t.fields.hidden);
    assert.equal(t.monitorButton.getAttribute('aria-pressed'),'true');
    t.photoButton.click();
    assert(classes.has('scene-device-clean'));
    t.framing.restoreButton.click();assert(!classes.size);
    t.photoButton.click();f.window.fire('keydown',{key:'Escape'});assert(!classes.size);
    t.sourceButton.click();t.photoButton.click();assert(f.calls.includes('photo'));
    f.emit({photoPending:false,canPhoto:true,busy:false});
    t.videoTab.click();t.menusButton.click();
    assert.doesNotMatch(t.root.textContent,/Grabar pantalla|Centro de control/);
    assert(!t.recordButton.hidden && t.modes.hidden && t.sourceButton.hidden);
    t.recordButton.click();assert(f.calls.includes('start'));
    f.emit({busy:false,phase:'idle',recording:false,canRecord:false,recordingReason:'Sin codificador.'});
    assert(t.recordButton.disabled && !t.status.hidden);
    assert.equal(t.status.textContent,'Sin codificador.');
    t.dispose();assert(!classes.size);
});

test('mobile recording uses the simulator shutter, stop button and on-device playback',()=>{
    const f=fixture({userAgent:'Android'}),t=f.toolbar,starts=[];
    f.document.body=f.document.createElement('body');
    f.controller.startRecording=(...args)=>starts.push(args);
    f.controller.monitorTarget=()=>({item:{url:'x'}});
    f.emit({canPrepareScreen:true,canIncludeMenus:false,canComposite:true,canNarrate:true});
    t.videoTab.click();assert(!t.recordButton.disabled && !t.clipButton.hidden);
    assert(!t.openButton.hidden && t.previewButton.hidden);
    assert.match(t.hint.textContent,/YouTube ni su audio.*grabador de pantalla del celular.*audio interno/);
    assert.match(t.steps.textContent,/Internet/);
    t.recordButton.click();assert.deepEqual(starts[0][3],{manual:true,replay:true});
    f.emit({busy:true,preparing:true,framing:true,captureKind:'video',linked:true,canRecord:false});
    assert.equal(t.framing.confirm.textContent,'Grabar');
    assert.match(t.framing.label.textContent,/enlace/);
    f.emit({busy:false,preparing:false,framing:false,canRecord:true,linked:false});
    t.sourceButton.click();
    assert.equal(t.recordButton.textContent,'Grabar solo 3D');
    t.quality.value='uhd';t.micButton.click();t.recordButton.click();
    assert.deepEqual(starts.at(-1),['uhd',false,{tabSound:false,voices:false,microphone:true},{manual:true}]);
    f.emit({busy:true,preparing:true,framing:true,captureKind:'video',canRecord:false});
    assert.equal(t.framing.confirm.textContent,'Grabar solo 3D');
    f.emit({preparing:false,framing:false,recording:true});
    assert(!t.indicator.hidden && !t.recordButton.hidden && !t.recordButton.disabled);
    assert.equal(t.indicator.textContent,'Detener');
    t.indicator.click();assert(f.calls.includes('stop'));
    f.publish({...f.result,kind:'video',mimeType:'video/mp4',filename:'scene.mp4'});
    f.emit({busy:false,phase:'idle',canRecord:true,recording:false});
    assert(!t.downloadLink.hidden && !t.previewButton.hidden);
    assert.equal(t.downloadLink.textContent,'Descargar último MP4 3D');
    f.publish({...f.result,kind:'video',blob:new Blob(['video'],{type:'video/mp4'}),filename:'scene.mp4',replay:{rows:[[0]]}});
    assert.equal(t.downloadLink.download,'scene.mp4');assert.equal(t.downloadLink.textContent,'Guardar MP4');
    f.publish({...f.result,kind:'video',blob:new Blob(['video'],{type:'video/webm'}),filename:'scene.webm',replay:{rows:[[0]]}});
    assert.equal(t.downloadLink.download,'scene.webm');assert.equal(t.downloadLink.textContent,'Guardar WebM');
    f.emit({epoch:2});assert(t.previewButton.hidden && t.downloadLink.hidden);
    t.dispose();
});

test('an original video can be reused for multiple takes but never after the monitor URL changes',()=>{
    const f=fixture({userAgent:'iPhone'}), t=f.toolbar, target={item:{url:'source'}}, file={name:'Mi vídeo.mp4'};
    f.controller.monitorTarget=()=>target;
    const create=f.document.createElement;
    let picker, call;
    f.document.createElement=tag=>tag==='input' ? (picker=create(tag)) : create(tag);
    f.controller.startRecording=(...args)=>{call=args;};
    f.emit({canPrepareScreen:true,canRecord:true,canIncludeMenus:false});
    t.videoTab.click();
    assert(!t.clipButton.hidden && !t.recordButton.hidden);
    t.clipButton.click();picker.files=[file];picker.fire('change');
    assert(t.modes.hidden && !t.soundRow.hidden && t.sourceButton.hidden);
    assert.match(t.hint.textContent,/Mi vídeo/);
    assert.doesNotMatch(t.hint.textContent,/grabador de pantalla/);
    t.recordButton.click();
    assert.equal(call[1],false);
    assert.equal(call[2].monitorSound,true);
    assert.deepEqual(call[3],{manual:true,clip:{file,target}});
    f.emit({busy:true,preparing:true,framing:true,localMonitor:true,captureKind:'video',canRecord:false});
    assert.match(t.framing.label.textContent,/Vídeo local/);
    assert.equal(t.framing.confirm.textContent,'Grabar');
    f.emit({busy:false,preparing:false,framing:false,localMonitor:false,canRecord:true});
    assert.equal(t.clip.file,file);
    target.item.url='other';f.emit({});
    assert(!t.clip && t.linked);
    t.dispose();
});

test('only two tab modes, defaulting to monitors for photos and videos with a device fallback',()=>{
    const f=fixture(), selections=[];
    const {monitorButton,menusButton,modes}=f.toolbar;
    assert(modes.hidden); assert(menusButton.disabled);
    assert.deepEqual(modes.children.map(item=>item.textContent),['3D + monitores','Con menús']);
    f.controller.capturePhoto=mode=>selections.push(['photo',mode]);
    f.controller.startRecording=(quality,mode)=>selections.push([quality,mode]);
    f.toolbar.photoButton.click();
    f.emit({canIncludeMenus:true,canComposite:true});
    assert.equal(monitorButton.getAttribute('aria-pressed'),'true');
    f.toolbar.photoButton.click(); f.toolbar.recordButton.click();
    menusButton.click(); assert.equal(menusButton.getAttribute('aria-pressed'),'true');
    f.toolbar.photoButton.click(); f.toolbar.recordButton.click();
    assert.deepEqual(selections,[['photo',false],['photo','monitors'],['hd','monitors'],['photo',true],['hd',true]]);
    f.emit({busy:true,withMenus:true,photoPending:true});
    assert(monitorButton.disabled && menusButton.disabled); assert.equal(f.toolbar.cancelButton.hidden,false);
    f.emit({epoch:1,busy:false,photoPending:false}); assert.equal(monitorButton.getAttribute('aria-pressed'),'true');
    f.emit({canComposite:false}); assert(monitorButton.hidden); assert.equal(menusButton.getAttribute('aria-pressed'),'true');
    f.toolbar.dispose();
});

test('the visible stop control lives outside the recorded scene and still stops the same recorder',()=>{
    const f=fixture(), {indicator}=f.toolbar;
    f.document.documentElement=f.document.createElement('html');
    f.document.body=f.document.createElement('body');
    f.document.documentElement.appendChild(f.document.body);
    f.emit({recording:true,busy:true,canIncludeMenus:true,withMenus:true,isolatedTab:true,elapsedMs:23000});
    assert.equal(indicator.hidden,false);
    assert.equal(indicator.parentNode,f.document.documentElement);
    assert(!walk(f.document.body).includes(indicator));
    assert.equal(indicator.textContent,'Detener');assert.match(indicator.title,/00:23/);
    assert.equal(indicator.getAttribute('aria-keyshortcuts'),'Alt+Shift+S');
    indicator.click(); assert(f.calls.includes('stop')); assert(indicator.hidden);
    f.toolbar.dispose();
});

test('a full tab without element isolation puts time in the browser title and restores it',()=>{
    const f=fixture(); f.document.title='Sala';
    f.emit({recording:true,busy:true,canIncludeMenus:true,withMenus:true,isolatedTab:false,elapsedMs:23000});
    assert(f.toolbar.indicator.hidden);assert.match(f.document.title,/00:23/);
    f.emit({elapsedMs:24000});assert.match(f.document.title,/00:24/);assert.doesNotMatch(f.document.title,/00:23/);
    f.emit({recording:false,busy:false});assert.equal(f.document.title,'Sala');
    f.emit({recording:true,busy:true,monitors:true,withMenus:false});assert(f.toolbar.indicator.hidden);
    f.document.title='Otra sala';f.toolbar.dispose();assert.equal(f.document.title,'Otra sala');
});

test('the keyboard stops a recording even when the browser cannot isolate the floating button',()=>{
    const f=fixture(), shortcut={code:'KeyS',shiftKey:true,altKey:true};
    f.window.fire('keydown',shortcut);
    assert(!f.calls.includes('stop'));
    f.emit({recording:true,busy:true,canIncludeMenus:true,withMenus:true,isolatedTab:false});
    assert(f.toolbar.indicator.hidden);
    f.window.fire('keydown',{...shortcut,repeat:true});assert(!f.calls.includes('stop'));
    const event=f.window.fire('keydown',shortcut);
    assert(event.defaultPrevented);assert.equal(f.calls.filter(key=>key==='stop').length,1);
    f.toolbar.dispose();
    assert([...f.window.handlers.values()].every(list=>!list.length));
});

test('the monitor mode is explicit, applies to both actions and allows saving while parked',()=>{
    const f=fixture(), choices=[];
    f.emit({canComposite:true,canIncludeMenus:true});
    const t=f.toolbar;
    f.controller.capturePhoto=mode=>choices.push(mode);
    f.controller.startRecording=(quality,mode)=>choices.push(mode);
    t.monitorButton.click(); t.photoButton.click(); t.recordButton.click();
    assert.deepEqual(choices,['monitors','monitors']); assert.equal(t.monitorButton.getAttribute('aria-pressed'),'true');
    f.emit({busy:true,transition:true,recording:true,monitors:true,canRecord:false,blockedReason:'Cambio de escenario en curso.',message:'En pausa'});
    assert.equal(t.recordButton.disabled,false); assert.equal(t.status.textContent,'En pausa');
    f.publish(f.result); assert.equal(t.downloadLink.clicks,1); t.dispose();
});
