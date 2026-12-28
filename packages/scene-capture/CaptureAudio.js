// One stable recorder track, even when people join, mute, or leave. Never
// loop sound back to the speakers or stop tracks owned by the room.
export function roomInputs(media, voices, microphone) {
    const inputs=new Map();
    const add=(track, volume=1)=>{
        const native=track?.mediaStreamTrack;
        if(native?.readyState==='live' && native.enabled!==false && !track.isMuted && volume>0)
            inputs.set(native, Math.min(volume,1));
    };
    if(media?.status!=='connected') return inputs;
    if(voices && !media.deafened && !media.playbackBlocked){
        for(const [id,entry] of media.audio){
            if(entry.muted || media.isMuted(id) || !media.member(id)) continue;
            add(entry.track,entry.volume??media.outputVolume);
        }
    }
    if(microphone && !media.muted && !media.isMuted(media.studio.client.user.id)){
        const publication=media.connection?.localParticipant.getTrackPublication?.('microphone');
        if(!publication?.isMuted) add(publication?.track);
    }
    return inputs;
}

export default class CaptureAudio {
    constructor(win, settings, room, onEnd) {
        this.win=win;
        this.settings=settings;
        this.room=room;
        this.onEnd=onEnd;
        this.inputs=new Map();
    }
    async open(tab, monitor) {
        const {tabSound,voices,microphone,inRoom}=this.settings;
        if(tabSound && !tab?.audioTrack) throw Error('Activa «Compartir audio de la pestaña» al elegirla o desactiva Sonido.');
        const Context=this.win.AudioContext || this.win.webkitAudioContext;
        if(!Context || !this.win.MediaStream) throw Error('Este navegador no permite mezclar audio. Prueba sin sonido.');
        const context=this.context=new Context();
        try {
            await context.resume();
            if(this.closed) return;
            if(context.state!=='running') throw Error();
            this.out=context.createMediaStreamDestination();
            this.track=this.out.stream.getAudioTracks()[0];
            this.meter=context.createAnalyser();
            this.meter.fftSize=512;
            this.levels=new Uint8Array(this.meter.fftSize);
            this.meter.connect(this.out);
            if(tabSound) this.tab=tab.audioTrack;
            if(this.settings.monitorSound && monitor) {
                this.monitor=context.createMediaElementSource(monitor);
                this.monitor.connect(this.meter);
                this.monitor.connect(context.destination);
            }
        } catch (_) {throw Error('No se pudo iniciar el audio de la grabación. Vuelve a intentarlo.');}
        if(microphone && !inRoom){
            // Standalone narration only. Inside a meeting use the published
            // microphone and obey all moderator and participant mute controls.
            let stream;
            try {
                stream=await this.win.navigator.mediaDevices.getUserMedia({video:false,audio:{echoCancellation:true,noiseSuppression:true}});
            } catch (_) {throw Error('Autoriza el micrófono o desactiva Mi voz para grabar.');}
            if(this.closed){for(const t of stream.getTracks()) t.stop(); return;}
            this.owned=stream;
            this.mic=stream.getAudioTracks()[0];
            if(this.mic?.readyState!=='live') throw Error('No se recibió el micrófono.');
            this.mic.addEventListener('ended',this.onEnd);
        }
        if(this.closed) return;
        if(inRoom && !this.room?.()) throw Error('La sala cambió. Revisa el audio antes de grabar.');
        this.update();
    }
    update() {
        if(this.closed || !this.track) return;
        const {voices,microphone,inRoom}=this.settings;
        // Tab sound already contains remote playback, never add it twice.
        const wanted=inRoom ? roomInputs(this.room?.(),voices&&!this.tab,microphone) : new Map();
        if(this.tab) wanted.set(this.tab,1);
        if(this.mic) wanted.set(this.mic,1);
        for(const [track,input] of this.inputs) if(!wanted.has(track)){
            input.node.disconnect(); input.gain.disconnect(); this.inputs.delete(track);
        }
        for(const [track,volume] of wanted){
            if(!this.inputs.has(track)){
                const node=this.context.createMediaStreamSource(new this.win.MediaStream([track]));
                const gain=this.context.createGain();
                node.connect(gain); gain.connect(this.meter); this.inputs.set(track,{node,gain});
            }
            const param=this.inputs.get(track).gain.gain;
            if(param.value!==volume) param.value=volume;
        }
    }
    signal() {
        if(this.closed || !this.meter) return false;
        this.meter.getByteTimeDomainData(this.levels);
        return this.levels.some(v=>Math.abs(v-128)>1);
    }
    close(){
        if(this.closed) return;
        this.closed=true;
        this.mic?.removeEventListener('ended',this.onEnd);
        if(this.owned) for(const t of this.owned.getTracks()) t.stop();
        for(const {node,gain} of this.inputs.values()){node.disconnect();gain.disconnect();}
        this.inputs.clear();
        this.monitor?.disconnect();
        this.meter?.disconnect();
        this.track?.stop();
        this.context?.close().catch(()=>{});
    }
}
