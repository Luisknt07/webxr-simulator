import * as THREE from 'three';
import XRMirror from '../render-three/src/XRMirror.js';

// The opaque XR framebuffer can only be copied within the session's frame.
// Use the existing one-eye mirror, never a second render of the simulation.
export function updateXRIndicator(ctx) {
    const capture = ctx.sceneCapture;
    const active = !!(ctx.vrMode && capture && (capture.record || capture.photo));
    ctx.xrMirror?.setCaptureActive(active);
    const show = active && capture.record?.started && !capture.record.stopping;
    if (!show) {
        const dot = ctx.recordingDot;
        if (dot) {
            dot.parent?.remove(dot);
            dot.geometry.dispose();
            dot.material.dispose();
            delete ctx.recordingDot;
        }
    } else if (!ctx.recordingDot) {
        const dot = new THREE.Mesh(new THREE.CircleBufferGeometry(.012,24),
            new THREE.MeshBasicMaterial({color:0xff2638,depthTest:false,depthWrite:false,transparent:true,fog:false}));
        dot.name='Grabación en curso';
        dot.position.set(.25,.23,-1.1);
        dot.renderOrder=10000;
        dot.frustumCulled=false;
        dot.raycast=()=>{};
        ctx.camera.add(dot);
        ctx.recordingDot=dot;
    }
    return active;
}

export function publicXRFrame(ctx,delta) {
    if(!ctx.vrMode) {
        if(ctx.recordingDot || ctx.xrMirror?.captureActive) updateXRIndicator(ctx);
        ctx.sceneCapture?.afterRender();
        return;
    }
    if(!ctx.sceneCapture) return;
    if(!ctx.sceneCapture.context.xr) ctx.sceneCapture.setContext({});
    if(!ctx.xrMirror) ctx.xrMirror=new XRMirror(ctx,{maxFPS:15});
    if(updateXRIndicator(ctx) && ctx.xrMirror.postRender(ctx.scene,ctx.camera,delta))
        ctx.sceneCapture.afterRender(undefined,true);
}

export function releasePublicMirror(ctx) {
    ctx.xrMirror?.dispose();
    delete ctx.xrMirror;
    if(ctx.recordingDot) updateXRIndicator({...ctx,vrMode:false});
    delete ctx.recordingDot;
}

// The headset mirror contains one rendered eye. Web players are removed
// in immersive mode, so a system recorder cannot add a hidden iframe.
export const xrCaptureNotes = Object.freeze([
    'YouTube no se muestra en RV y su audio tampoco se graba.',
    'Para grabar lo que ves, usa el grabador del visor si está disponible.',
    'Vista de un ojo · Hasta 15 fps · El punto rojo indica grabación.',
    'Al salir de RV, descarga el archivo desde Cámara.'
]);

export function captureActions(menu) {
    const ctx=menu.ctx, capture=ctx.sceneCapture;
    if(!capture) return [];
    const state=capture.getState(), active=state.recording||state.preparing;
    async function run(action) {
        ctx.ensureCaptureToolbar?.();
        menu.close();
        try { await action(); }
        catch(error) {
            if(!ctx.vrMode || error.name==='AbortError') return;
            menu.open('capture');
            menu.error=error.message;
            menu.dirty=true;
            if(menu.opened) menu.paint();
        }
    }
    if (menu.captureChoice && !state.busy) {
        const photo=menu.captureChoice==='photo';
        return [
            ['xr-confirm',photo?'Tomar foto':'Grabar vídeo',()=>{
                menu.captureChoice=null;
                if (photo) return run(()=>capture.capturePhoto());
                const options={microphone:!!menu.recordVoice,voices:!!(state.inRoom && menu.recordRoom)};
                menu.recordVoice=menu.recordRoom=false;
                return run(()=>capture.startRecording('hd',false,options));
            },photo?!state.canPhoto:!state.canRecord],
            ['xr-cancel','Volver',()=>{menu.captureChoice=null;}]
        ];
    }
    if (state.photoPending || state.preparing) return [['xr-cancel','Cancelar captura',()=>run(()=>capture.cancel())]];
    const rows=[
        ['xr-video',active?'Detener y guardar':'Preparar vídeo',()=>{
            if(active) return run(()=>capture.stopRecording());
            menu.captureChoice='video';
        },!active&&!state.canRecord],
        ['xr-photo','Preparar foto',()=>{menu.captureChoice='photo';},active||!state.canPhoto]
    ];
    if(!active && state.canRecord) {
        if(state.inRoom || state.canNarrate) rows.push(['xr-voice','Mi voz · '+(menu.recordVoice?'Sí':'No'),()=>{menu.recordVoice=!menu.recordVoice;menu.dirty=true;}]);
        if(state.inRoom) rows.push(['xr-room','Voces de la sala · '+(menu.recordRoom?'Sí':'No'),()=>{menu.recordRoom=!menu.recordRoom;menu.dirty=true;}]);
    }
    return rows;
}
