import * as THREE from 'three';
import spatialPanel from '../../../render-three/src/SpatialPanel.cjs';

/** A room helper, not a machine/collider/checkpoint actor. One decoded video
 * feeds both sides of the monitor and the optional expanded desktop view. */
export default class RoomPresentationView {
 constructor(studio,dom=document){
  this.studio=studio;this.dom=dom;this.object=new THREE.Group();this.object.name='Monitor de presentaciones';this.object.visible=false;this.geometries=new Set();this.materials=new Set();
  const plane=spatialPanel.geometry(1,1,.045);this.geometries.add(plane);
  this.placeholder=dom.createElement('canvas');this.placeholder.width=1280;this.placeholder.height=720;const c=this.placeholder.getContext('2d');if(c){spatialPanel.paint(c,1280,720);c.textAlign='center';c.fillStyle='#e8fff9';c.font='600 58px Arial';c.fillText('Monitor de presentaciones',640,300);c.fillStyle='#acd7db';c.font='30px Arial';c.fillText('Comparte una pestaña, ventana o pantalla desde un PC',640,375);c.font='24px Arial';c.fillText('La cámara y el micrófono mantienen sus propios controles',640,440);}
  this.placeholderTexture=new THREE.CanvasTexture(this.placeholder);this.placeholderTexture.encoding=THREE.sRGBEncoding;this.placeholderTexture.minFilter=THREE.LinearFilter;this.placeholderTexture.generateMipmaps=false;
  this.screenMaterial=spatialPanel.material(this.placeholderTexture);this.materials.add(this.screenMaterial);this.faces=[];
  this.labelCanvas=dom.createElement('canvas');this.labelCanvas.width=1280;this.labelCanvas.height=112;this.labelTexture=new THREE.CanvasTexture(this.labelCanvas);this.labelTexture.encoding=THREE.sRGBEncoding;this.labelTexture.generateMipmaps=false;this.labelTexture.minFilter=THREE.LinearFilter;const labelMaterial=spatialPanel.material(this.labelTexture);this.materials.add(labelMaterial);
  for(const sign of [1,-1]){const face=new THREE.Mesh(plane,this.screenMaterial);face.position.z=sign*.006;face.rotation.y=sign<0?Math.PI:0;face.scale.set(3.2,1.8,1);this.object.add(face);this.faces.push(face);const label=new THREE.Mesh(plane,labelMaterial);label.position.set(0,1.08,sign*.007);label.rotation.y=sign<0?Math.PI:0;label.scale.set(2.7,.25,1);this.object.add(label);}
  this.object.traverse(o=>{Object.assign(o.userData,{editorRuntimeHelper:true,editorNonCollidable:true});if(o.isMesh)o.raycast=()=>{};});this.paintLabel('Sin presentación · comparte desde un PC');
 }
 paintLabel(value){if(this.labelText===value)return;this.labelText=value;const c=this.labelCanvas.getContext('2d');if(c){spatialPanel.paint(c,1280,112,{fill:'rgba(30,44,63,.86)',radius:44});c.fillStyle='#ddfff5';c.font='600 42px Arial';c.textAlign='center';c.textBaseline='middle';c.fillText(value,640,56,1220);this.labelTexture.needsUpdate=true;}}
 setElement(element){if(this.element===element)return;this.element=element;if(this.videoTexture)this.videoTexture.dispose();this.videoTexture=null;if(element){this.videoTexture=new THREE.VideoTexture(element);this.videoTexture.encoding=THREE.sRGBEncoding;this.videoTexture.generateMipmaps=false;this.videoTexture.minFilter=THREE.LinearFilter;}if(this.overlay)this.fillOverlay();}
 fillOverlay(){if(!this.overlay)return;this.videoHost.textContent='';if(this.element)this.videoHost.appendChild(this.element);else{const p=this.dom.createElement('p');p.textContent='Esperando una pantalla compartida…';this.videoHost.appendChild(p);}this.overlayTitle.textContent=this.labelText;}
 openExpanded(){
  if(this.overlay)return;const dom=this.dom;this.previousFocus=dom.activeElement;this.studio.editor.hooks.unlock();this.studio.editor.hooks.clearKeyboard();
  const overlay=this.overlay=dom.createElement('section');overlay.className='studio-presentation-dialog';overlay.setAttribute('role','dialog');overlay.setAttribute('aria-modal','true');overlay.setAttribute('aria-label','Presentación compartida');const bar=dom.createElement('header');this.overlayTitle=dom.createElement('strong');bar.appendChild(this.overlayTitle);
  const full=dom.createElement('button');full.type='button';full.textContent='Pantalla completa';full.disabled=!overlay.requestFullscreen;full.addEventListener('click',()=>{if(overlay.requestFullscreen)overlay.requestFullscreen().catch(()=>{});});bar.appendChild(full);const close=dom.createElement('button');close.type='button';close.textContent='Cerrar';close.setAttribute('aria-label','Cerrar presentación ampliada');close.addEventListener('click',()=>this.closeExpanded());bar.appendChild(close);overlay.appendChild(bar);
  this.videoHost=dom.createElement('div');this.videoHost.className='studio-presentation-video';overlay.appendChild(this.videoHost);overlay.addEventListener('keydown',e=>{e.stopPropagation();if(e.key==='Escape'){e.preventDefault();this.closeExpanded();}if(e.key==='Tab'){e.preventDefault();(dom.activeElement===close&&!full.disabled?full:close).focus();}});for(const type of ['pointerdown','pointerup','click','keyup'])overlay.addEventListener(type,e=>e.stopPropagation());dom.body.appendChild(overlay);this.fillOverlay();close.focus();
 }
 closeExpanded(){if(!this.overlay)return;const overlay=this.overlay;this.overlay=null;if(this.element&&this.studio.roomMedia.screen.element()===this.element)this.dom.body.appendChild(this.element);if(this.dom.fullscreenElement===overlay&&this.dom.exitFullscreen)this.dom.exitFullscreen().catch(()=>{});overlay.remove();if(this.previousFocus&&this.previousFocus.isConnected)this.previousFocus.focus();this.videoHost=null;}
 tick(){
  const s=this.studio,state=s.roomMedia.screen.state(),placed=Boolean(s.room&&state.monitor),active=placed&&Boolean(state.presenterId);
  this.targetPanelId=active ? state.monitor.panelId || null : null;
  // Old rooms can still have a saved pose without a workshop panel.
  this.object.visible=placed&&!state.monitor.panelId;
  if(!placed){this.setElement(null);this.closeExpanded();if(this.object.parent)this.object.parent.remove(this.object);return;}
  if(this.object.visible){const scene=s.ctx.scene||s.editor.root;if(this.object.parent!==scene)scene.add(this.object);this.object.position.fromArray(state.monitor.position);this.object.quaternion.fromArray(state.monitor.quaternion);}
  const person=s.room.participants.find(p=>p.id===state.presenterId),name=person&&person.displayName||'Participante';this.paintLabel(active?'Presenta '+name:'Sin presentación · comparte desde un PC');this.setElement(active?s.roomMedia.screen.element():null);
  const ready=!!this.element&&!this.element.error&&this.element.readyState>=2&&this.element.videoWidth>0&&this.element.videoHeight>0,map=ready?this.videoTexture:this.placeholderTexture;if(this.screenMaterial.map!==map){this.screenMaterial.map=map;this.screenMaterial.needsUpdate=true;}
  const aspect=ready&&this.element.videoWidth/this.element.videoHeight;for(const face of this.faces)face.scale.set(aspect>0?Math.min(3.2,1.8*aspect):3.2,aspect>0?Math.min(1.8,3.2/aspect):1.8,1);
  if(this.overlayTitle)this.overlayTitle.textContent=this.labelText;if(!active||s.ctx.vrMode)this.closeExpanded();
 }
 clear(){this.targetPanelId=null;this.object.visible=false;this.setElement(null);this.closeExpanded();if(this.object.parent)this.object.parent.remove(this.object);this.screenMaterial.map=this.placeholderTexture;this.screenMaterial.needsUpdate=true;}
 dispose(){this.clear();if(this.object.parent)this.object.parent.remove(this.object);for(const g of this.geometries)g.dispose();for(const m of this.materials)m.dispose();this.placeholderTexture.dispose();this.labelTexture.dispose();}
}
