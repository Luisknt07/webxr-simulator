import * as THREE from 'three';
import schema from '../shared/workshop.cjs';

// A real desktop document, aligned with the room's monitor. External HTML is
// never read or rasterized; immersive viewers use the existing video/share path.
export default class WorkshopBrowserSurface{
 constructor(studio,dom=document){this.studio=studio;this.dom=dom;this.generation=0;}
 element(tag,text,parent){const e=this.dom.createElement(tag);if(text!==undefined)e.textContent=text;if(parent)parent.appendChild(e);return e;}
 button(title,action,parent){const b=this.element('button',title,parent);b.type='button';b.addEventListener('click',()=>{Promise.resolve().then(action).catch(e=>this.message(e.message));});return b;}
 message(text){if(this.notice)this.notice.textContent=text;else this.studio.message(text);}
 open(item){
  this.close();if(this.studio.ctx.vrMode)return;this.id=item.id;this.previousFocus=this.dom.activeElement;this.studio.close();this.studio.editor.hooks.unlock();this.studio.editor.hooks.clearKeyboard();
  const root=this.root=this.element('section');root.className='studio-station-browser';root.setAttribute('aria-label','Navegador del monitor');root.dataset.monitorId=item.id;
  const toolbar=this.element('form',undefined,root);toolbar.className='studio-station-browser-bar';this.button('Inicio',()=>this.navigate('smarttwin://start'),toolbar);this.address=this.element('input',undefined,toolbar);this.address.type='url';this.address.placeholder='https://';this.address.setAttribute('aria-label','Dirección web del monitor');this.address.maxLength=2048;const go=this.element('button','Ir',toolbar);go.type='submit';this.button('Recargar',()=>this.load(this.loaded),toolbar);this.button('Cerrar',()=>this.close(),toolbar);toolbar.addEventListener('submit',e=>{e.preventDefault();if(this.address.value)this.navigate(this.address.value).catch(error=>this.message(error.message));});
  const links=this.element('div',undefined,root);links.className='studio-station-browser-links';this.external=this.element('a','Abrir en otra pestaña',links);this.external.target='_blank';this.external.rel='noopener noreferrer';this.accept=this.button('Ver dirección compartida',()=>{const target=this.studio.workshop.items.find(v=>v.id===this.id);if(target)this.load(target);},links);this.accept.hidden=true;this.notice=this.element('span','',links);
  this.content=this.element('div',undefined,root);this.content.className='studio-station-browser-content';for(const type of ['pointerdown','pointerup','click','wheel','keydown','keyup'])root.addEventListener(type,e=>e.stopPropagation());root.addEventListener('focusin',()=>this.studio.editor.hooks.clearKeyboard());root.addEventListener('keydown',e=>{if(e.key==='Escape'){e.preventDefault();this.close();}});
  // Project a single document directly into the monitor's screen quadrilateral.
  // Nested CSS camera/object rotations at exactly 90 degrees paint correctly in
  // Chromium but lose pointer hits; one homography keeps inputs and iframes live.
  this.layer=this.element('div');Object.assign(this.layer.style,{position:'fixed',left:'0',top:'0',pointerEvents:'none',zIndex:'800'});this.layer.className='studio-station-browser-layer';Object.assign(root.style,{position:'absolute',left:'0',top:'0',transformOrigin:'0 0'});this.layer.appendChild(root);this.dom.body.appendChild(this.layer);this.load(item);this.tick();
  if(this.address&&this.layer.style.display!=='none')this.address.focus({preventScroll:true});
 }
 async navigate(url){const source=schema.webSource(url.trim()),id=this.id,generation=this.generation,w=this.studio.workshop;this.message('Cargando…');let item={...w.items.find(v=>v.id===id),...source};if(w.editable){await w.navigate(id,source.url);item=w.items.find(v=>v.id===id);}if(this.id!==id||this.generation!==generation)return;if(item.type==='video'){this.close();return w.openBrowser(item);}this.load(item);}
 load(item){
  if(!item||!this.content)return;this.unload();this.loaded={...item};this.loadedUrl=item.url;this.address.value=item.type==='home'?'':item.url;this.external.hidden=item.type==='home'||!!item.asset;this.external.href=item.type==='home'?'about:blank':item.url;this.accept.hidden=true;this.message(this.studio.room?'Dirección compartida · la navegación es personal':'Navegador personal');
  if(item.type==='home'){
   const home=this.element('div',undefined,this.content);home.className='studio-station-browser-home';this.element('h1','Tu monitor de trabajo',home);this.element('p','Escribe una dirección HTTPS o abre uno de estos recursos.',home);const choices=this.element('div',undefined,home),workshop=this.studio.workshop;
   if(!item.startUrl)this.button(workshop.guideLabel,()=>{const id=this.id;this.close();return workshop.stationAction('tutorial',id);},choices);
   this.button('YouTube',()=>this.navigate('https://www.youtube.com/watch?v=M7lc1UVf-VE'),choices);
   this.button('Compartir pestaña del PC',()=>workshop.stationAction('share',this.id),choices);
   if(this.studio.room)this.button('Ampliar presentación',()=>{const p=this.studio.roomPresentation;if(p&&p.element)p.openExpanded();else this.message('Aún no hay una presentación compartida.');},choices);
   this.element('p','En RV puedes ver el video o la presentación compartida en este mismo monitor.',home);return;
  }
  if(item.type==='video'){this.close();this.studio.workshop.openBrowser(item);return;}
  if(new URL(item.url).origin===new URL(this.dom.baseURI).origin){this.element('p','Abre las páginas de esta aplicación en otra pestaña.',this.content);return;}
  const iframe=this.frame=this.element('iframe',undefined,this.content);iframe.title=item.label||'Página web del monitor';iframe.setAttribute('sandbox','allow-scripts allow-same-origin allow-forms allow-presentation');iframe.allow='fullscreen; picture-in-picture; encrypted-media';iframe.referrerPolicy='strict-origin-when-cross-origin';iframe.src=item.embed;this.message('Si el sitio no se muestra, usa «Abrir en otra pestaña».');
 }
 unload(){if(this.frame){this.frame.src='about:blank';this.frame.remove();this.frame=null;}if(this.content)this.content.textContent='';}
 tick(){
  if(!this.root)return;const s=this.studio,w=s.workshop,entry=w.view&&w.view.nodes.get(this.id),canvas=s.ctx.renderer&&s.ctx.renderer.domElement,camera=s.ctx.camera;
  if(!entry||entry.bar?.mode==='closed'||s.ctx.vrMode||s.editor.active||s.ctx.drivingVehicle||!canvas||!camera){this.close();return;}
  for(let parent=entry.node;parent;parent=parent.parent)if(!parent.visible){this.close();return;}
  if(entry.bar?.mode==='minimized'){this.layer.style.display='none';return;}
  const panel=entry.node.userData.browserPanel;panel.updateWorldMatrix(true,false);camera.updateWorldMatrix(true,false);camera.matrixWorldInverse.getInverse(camera.matrixWorld);const p=panel.getWorldPosition(new THREE.Vector3()),eye=camera.getWorldPosition(new THREE.Vector3()),normal=new THREE.Vector3(0,0,1).transformDirection(panel.matrixWorld),distance=eye.distanceTo(p),projected=p.clone().project(camera);
  if(distance>7){this.close();return;}let visible=normal.dot(eye.clone().sub(p))>0&&!s.ctx.studioMenuOpen&&!s.ctx.publicDialogOpen&&projected.z>=-1&&projected.z<=1&&Math.abs(projected.x)<2&&Math.abs(projected.y)<2;
  if(performance.now()-(this.lastOcclusion||0)>120){this.lastOcclusion=performance.now();const world=s.ctx.collisionWorld;this.occluded=!!(world&&world.rayBlocked&&world.rayBlocked(eye,p));}visible=visible&&!this.occluded;this.layer.style.display=visible?'':'none';
  if(!visible)return;const rect=canvas.getBoundingClientRect();this.width=rect.width;this.height=rect.height;Object.assign(this.layer.style,{left:rect.left+'px',top:rect.top+'px',width:rect.width+'px',height:rect.height+'px'});if(!this.project(panel,camera,rect))this.layer.style.display='none';
  const current=w.items.find(v=>v.id===this.id);this.accept.hidden=!current||current.url===this.loadedUrl;if(!this.accept.hidden)this.message('Hay una nueva dirección compartida.');
 }
 project(panel,camera,rect){const points=[[-1.2,.675],[1.2,.675],[1.2,-.675],[-1.2,-.675]].map(v=>new THREE.Vector3(v[0],v[1],.003).applyMatrix4(panel.matrixWorld).project(camera));if(points.some(p=>p.z<-1||p.z>1))return false;const q=points.map(p=>({x:(p.x*.5+.5)*rect.width,y:(.5-p.y*.5)*rect.height})),[a,b,c,d]=q,dx1=b.x-c.x,dx2=d.x-c.x,dx3=a.x-b.x+c.x-d.x,dy1=b.y-c.y,dy2=d.y-c.y,dy3=a.y-b.y+c.y-d.y,det=dx1*dy2-dx2*dy1;if(Math.abs(det)<.0001)return false;const g=(dx3*dy2-dx2*dy3)/det,h=(dx1*dy3-dx3*dy1)/det,A=b.x-a.x+g*b.x,B=d.x-a.x+h*d.x,D=b.y-a.y+g*b.y,E=d.y-a.y+h*d.y;const values=[A/1024,D/1024,0,g/1024,B/576,E/576,0,h/576,0,0,1,0,a.x,a.y,0,1];if(values.some(v=>!Number.isFinite(v)))return false;this.root.style.transform='matrix3d('+values.join(',')+')';return true;}
 close(){this.generation++;this.unload();if(this.layer)this.layer.remove();if(this.root)this.root.remove();this.root=this.layer=this.content=this.address=this.notice=this.external=this.accept=null;this.id=null;this.width=this.height=0;this.lastOcclusion=0;this.occluded=false;if(this.previousFocus&&this.previousFocus.isConnected)this.previousFocus.focus();}
 dispose(){this.close();}
}
