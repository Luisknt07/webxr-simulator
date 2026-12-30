import * as THREE from 'three';

// Solo preview never publishes a MediaStream. Joining a room or changing the
// project invalidates even a picker that the visitor hasn't answered yet.
export default class LocalPresentation {
  constructor(workshop) {
    this.workshop=workshop;
    this.onExit=()=>this.stop();
  }
  async start(id) {
    if (this.targetPanelId) return;
    const {studio,dom,ctx}=this.workshop, win=dom.defaultView;
    if (studio.room || ctx.vrMode || !win.navigator.mediaDevices?.getDisplayMedia) {
      studio.message('Para proyectar, elige una pantalla desde un PC compatible. En Sala grupal puedes ver la del presentador.');
      return;
    }
    const element=this.element=dom.createElement('video');
    this.targetPanelId=id;
    studio.editor.hooks.unlock();
    studio.editor.hooks.clearKeyboard();
    win.addEventListener('pagehide',this.onExit);
    try {
      const stream=await win.navigator.mediaDevices.getDisplayMedia({
        video:{frameRate:{ideal:24,max:30}},audio:false,selfBrowserSurface:'exclude'
      });
      if (this.element!==element || studio.room) {
        stream.getTracks().forEach(t=>t.stop());
        if(this.element===element)this.stop();
        return;
      }
      element.muted=true;
      element.playsInline=true;
      element.srcObject=stream;
      const track=stream.getVideoTracks()[0];
      if (!track || track.readyState==='ended') throw Error();
      track.addEventListener('ended',this.onExit);
      element.addEventListener('error',this.onExit);
      await element.play();
      if(this.element!==element)return;
      const map=this.videoTexture=new THREE.VideoTexture(element);
      map.encoding=THREE.sRGBEncoding;
      map.minFilter=map.magFilter=THREE.LinearFilter;
      map.generateMipmaps=false;
      studio.message('Vista local. Selecciona el monitor otra vez para detener. Para presentar al grupo, entra en Sala grupal.');
    } catch(error) {
      if (this.element!==element) return;
      this.stop();
      studio.message(error.name==='NotAllowedError'?'No se compartió ninguna pantalla.':'No se pudo mostrar la pantalla. Vuelve a elegir una pestaña o ventana.');
    }
  }
  stop() {
    const element=this.element;
    if (!element)return;
    this.element=null;
    this.targetPanelId=null;
    this.workshop.dom.defaultView.removeEventListener('pagehide',this.onExit);
    element.removeEventListener('error',this.onExit);
    for(const track of element.srcObject?.getTracks()||[]){
      track.removeEventListener('ended',this.onExit);
      track.stop();
    }
    element.pause();
    element.srcObject=null;
    this.videoTexture?.dispose();
    this.videoTexture=null;
  }
}
