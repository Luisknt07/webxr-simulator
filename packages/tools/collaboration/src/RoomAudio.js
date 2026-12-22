// Browser processing stays in the capture path so its echo canceller also sees
// remote playback. Avoid a second compressor/noise gate that clips syllables.
export const ROOM_AUDIO_CAPTURE={echoCancellation:true,noiseSuppression:true,autoGainControl:true,channelCount:1,sampleRate:48000,latency:.02};
export const ROOM_AUDIO_PUBLISH={audioPreset:{maxBitrate:48000},dtx:false,red:true,forceStereo:false,stopMicTrackOnMute:true};

function speakerTone(){
 const rate=16000,samples=rate,buffer=new ArrayBuffer(44+samples*2),v=new DataView(buffer),word=(at,s)=>{for(let i=0;i<s.length;i++)v.setUint8(at+i,s.charCodeAt(i));};
 word(0,'RIFF');v.setUint32(4,36+samples*2,true);word(8,'WAVE');word(12,'fmt ');v.setUint32(16,16,true);v.setUint16(20,1,true);v.setUint16(22,1,true);v.setUint32(24,rate,true);v.setUint32(28,rate*2,true);v.setUint16(32,2,true);v.setUint16(34,16,true);word(36,'data');v.setUint32(40,samples*2,true);
 for(let i=0;i<samples;i++){const t=i/rate,phase=t%.5,envelope=phase<.3?Math.min(1,phase/.025,(.3-phase)/.025):0;v.setInt16(44+i*2,Math.sin(2*Math.PI*(t<.5?660:880)*t)*envelope*.15*32767,true);}return new Blob([buffer],{type:'audio/wav'});
}

/** Explicit, local-only microphone recording. Capture stops BEFORE playback;
 * no live self-monitor, publication, upload, or stored profile recording. */
export class RoomAudioCheck {
 constructor(options={}){this.options=options;this.status='idle';this.level=0;this.generation=0;this.durationMs=options.durationMs||3000;this.urlAPI=options.urlAPI||URL;}
 subscribe(listener){
  if(!this.listeners)this.listeners=new Set();
  this.listeners.add(listener);
  return ()=>this.listeners.delete(listener);
 }
 changed(){
  if(this.options.onChange)this.options.onChange(this);
  if(this.listeners)for(const listener of this.listeners)listener(this);
 }
 stopCapture(){clearTimeout(this.timer);clearInterval(this.meterTimer);this.level=0;if(this.stream){this.stream.getTracks().forEach(t=>t.stop());this.stream=null;}if(this.context){this.context.close().catch(()=>{});this.context=null;}}
 stopPlayback(){if(this.player){this.player.onended=null;this.player.pause();this.player.removeAttribute('src');this.player.load();this.player.remove();this.player=null;}if(this.playbackURL){this.urlAPI.revokeObjectURL(this.playbackURL);this.playbackURL=null;}this.playing=false;}
 cancel(){this.generation++;if(this.recorder){this.recorder.onstop=null;this.recorder.onerror=null;this.recorder.ondataavailable=null;if(this.recorder.state!=='inactive')this.recorder.stop();this.recorder=null;}this.stopCapture();this.stopPlayback();if(this.resultURL)this.urlAPI.revokeObjectURL(this.resultURL);this.resultURL=null;this.status='idle';this.error='';this.changed();}
 async record(){
  this.cancel();const generation=this.generation;this.status='requesting';this.changed();
  try{
   const devices=this.options.mediaDevices||(typeof navigator!=='undefined'&&navigator.mediaDevices);if(!devices||!devices.getUserMedia)throw Error('El micrófono requiere un navegador compatible y HTTPS.');
   const stream=await devices.getUserMedia({audio:this.options.capture?this.options.capture():{...ROOM_AUDIO_CAPTURE},video:false});if(generation!==this.generation){stream.getTracks().forEach(t=>t.stop());return;}
   this.stream=stream;this.settings=stream.getAudioTracks()[0].getSettings();const Recorder=this.options.Recorder||(typeof MediaRecorder!=='undefined'&&MediaRecorder);if(!Recorder)throw Error('Este navegador no permite grabar la prueba local.');
   const mime=['audio/webm;codecs=opus','audio/mp4','audio/ogg;codecs=opus'].find(type=>Recorder.isTypeSupported(type)),recorder=this.recorder=new Recorder(stream,{...(mime?{mimeType:mime}:{}),audioBitsPerSecond:64000}),chunks=[];let size=0;
   recorder.ondataavailable=e=>{if(generation===this.generation&&e.data&&e.data.size){size+=e.data.size;if(size>1024*1024){this.cancel();this.error='La prueba excedió el tamaño permitido.';this.status='error';this.changed();return;}chunks.push(e.data);}};
   recorder.onstop=()=>{if(generation!==this.generation)return;this.recorder=null;this.stopCapture();if(!size){this.error='No se recibió audio del micrófono.';this.status='error';}else{this.resultURL=this.urlAPI.createObjectURL(new Blob(chunks,{type:recorder.mimeType||mime||'audio/webm'}));this.status='ready';}this.changed();};
   recorder.onerror=()=>{if(generation!==this.generation)return;this.cancel();this.error='No se pudo grabar el micrófono.';this.status='error';this.changed();};
   const AudioContext=this.options.AudioContext||(typeof window!=='undefined'&&(window.AudioContext||window.webkitAudioContext));if(AudioContext){try{this.context=new AudioContext();this.context.resume().catch(()=>{});const source=this.context.createMediaStreamSource(stream),analyser=this.context.createAnalyser();analyser.fftSize=512;source.connect(analyser);const samples=new Uint8Array(analyser.fftSize);this.meterTimer=setInterval(()=>{analyser.getByteTimeDomainData(samples);this.level=Math.min(1,Math.sqrt(samples.reduce((sum,v)=>sum+Math.pow((v-128)/128,2),0)/samples.length)*4);},80);}catch(_){/* Recording remains usable without a level meter. */}}
   recorder.start(250);this.status='recording';this.timer=setTimeout(()=>{if(generation===this.generation&&recorder.state!=='inactive'){recorder.stop();this.stopCapture();}},this.durationMs);this.changed();
  }catch(error){if(generation!==this.generation)return;this.stopCapture();this.error=error.name==='NotAllowedError'?'Autoriza el micrófono para grabar la prueba.':error.message;this.status='error';this.changed();}
 }
 async play(speaker=false){
  this.stopPlayback();const generation=this.generation;if(this.status==='requesting'||this.status==='recording')throw Error('Termina la grabación antes de escucharla.');if(!speaker&&!this.resultURL)throw Error('Graba primero una prueba del micrófono.');
  const dom=this.options.document||(typeof document!=='undefined'&&document);const audio=this.player=dom.createElement('audio');audio.src=speaker?(this.playbackURL=this.urlAPI.createObjectURL(speakerTone())):this.resultURL;audio.volume=.8;audio.onended=()=>{this.stopPlayback();this.changed();};
  try{const sink=this.options.output&&this.options.output();if(sink&&sink!=='default'&&audio.setSinkId)await audio.setSinkId(sink);if(generation!==this.generation||this.player!==audio)return;await audio.play();if(generation!==this.generation||this.player!==audio){audio.pause();return;}this.playing=true;this.changed();}catch(error){if(generation!==this.generation)return;this.stopPlayback();this.error='No se pudo reproducir la prueba. Revisa la salida de audio y vuelve a pulsar Escuchar.';this.changed();throw error;}
 }
 dispose(){this.cancel();}
}
