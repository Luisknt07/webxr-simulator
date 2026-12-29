import * as THREE from 'three';
import XRMenuLauncher from '../../../navigation-ui/XRMenuLauncher.js';
import sketch from '../shared/sketch.cjs';
import {guideTexture} from './SketchGuides.js';
import {formats} from './Artwork.js';
import {instrument} from './SketchRender.js';

const V=THREE.Vector3;
const drawing=mode=>['draw','erase','pen3d'].includes(mode);
const owner=c=>c?.userData?.xrDirectTouch?c.controller:c;
const valid=data=>{
  if(!data||data.desktop||data.enabled===false||!data.inputSource)return false;
  const u=data.controller.userData;
  if(u.grabbing||u.xrHeldObject?.held||u.xrSprayGrip?.held||u.xrToolRay||u.vehicleCabGrip||u.xrRaySuppressed)return false;
  return data.inputSource.hand?u.xrHandContact?.valid===true:data.controller.visible!==false;
};
const W=1024,H=832;
const shaftTool=kind=>!['spray','tape','erase','sponge'].includes(kind);
const gripRadii={pencil:.0047,brush:.005,oil:.005,marker:.009,highlight:.009,spray:.032,tape:.029,erase:.017,
  knife:.007,charcoal:.0058,pastel:.0073,ink:.0053,sponge:.026};

// Contact volume in the handle frame (+Y down the shaft). Only the simulated
// controller glove uses a pose profile. Native XRHand joints stay measured.
function handPose(tool,kind){
  const handle=new THREE.Group(),shaft=shaftTool(kind);
  const radius=gripRadii[kind];
  handle.position.fromArray(tool.userData.gripCenter);
  if(shaft)handle.rotation.x=Math.PI/2;
  if(kind==='erase'||kind==='sponge')handle.rotation.z=Math.PI/2;
  handle.userData.editorRuntimeHelper=true;handle.userData.editorNonCollidable=true;
  tool.add(handle);
  const half=new V(radius,shaft ? .045 :kind==='spray' ? .068 :kind==='tape' ? .028 :.038,kind==='erase' ? .011 :kind==='sponge' ? .022 :radius);
  return {object:tool,handle,held:true,handleRadius:radius,shape:shaft||kind==='spray'?'cylinder':'box',
    artGrip:true,profile:shaft?'tripod':kind,contactBounds:new THREE.Box3(half.clone().negate(),half)};
}

export default class WorkshopXRTools {
  constructor(w){
    this.w=w;
    this.origin=new V();this.rotation=new THREE.Quaternion();this.tipPoint=new V();
    this.scratch=new V();this.inverse=new THREE.Matrix4();
    this.penBack=new V();this.penAcross=new V();this.penUp=new V();
    this.method='auto';this.steady=true;this.filtered=new THREE.Quaternion();this.anchor=new V();
    this.closed=new WeakMap();this.regions=[];
    this.launcher=new XRMenuLauncher(w.ctx,{
      label:()=>w.meter.active||!w.sketchEnabled?'Metro':'Sketch',hint:()=>w.toolsLabel,
      bodyOffset:{x:.225,y:-.29,z:.48},
      wristSide:()=>this.handedness==='right'?'left':'right',
      isOpen:()=>!!this.menu?.visible||!!w.monitorAddress?.mesh,
      enabled:()=>!!w.toolsLabel&&w.editable&&!w.inputBlocked&&!w.gesture&&!w.panelGesture&&!w.ctx.warehouseXR?.opened&&
        (w.mode!=='select'||!w.ctx.xrSceneMenu&&!w.ctx.studio),
      open:()=>this.open()
    });
  }
  get handedness(){return this.side||this.controllerSide||this.w.ctx.handedness||'right';}
  get contactOnly(){return this.method==='tip'&&this.kind!=='spray'&&(this.w.surfacePainting||['draw','erase'].includes(this.w.mode));}
  accepts(c){return !this.side||this.rows.some(r=>r.controller===owner(c)&&r.inputSource?.handedness===this.side);}
  get rows(){return this.w.ctx.raycontrol?.controllers||[];}
  get kind(){
    const w=this.w;
    if(w.meter.active)return 'tape';
    if(w.erasing)return 'erase';
    if(['sponge','ink'].includes(w.activePaint?.kind))return w.activePaint.kind;
    if(w.activePaint?.flat!=null)return w.activePaint.kind;
    if(w.sculpting)return 'brush';
    if(drawing(w.mode))return w.brush;
  }
  available(c){return valid(this.rows.find(d=>d.controller===owner(c)));}
  bind(c){
    if(!this.w.ctx.vrMode||!this.accepts(c))return;
    const source=this.rows.find(d=>d.controller===owner(c));
    if(!valid(source))return;
    if(this.controller!==source.controller)this.detach();
    this.controller=source.controller;
    this.controllerSide=source.inputSource.handedness;
  }
  detach(){
    if(this.contactToken)this.w.cancel(this.contactToken);
    if(this.pinchToken)this.w.cancel(this.pinchToken);
    this.pinchToken=null;
    this.contactToken=null;this.contact=null;this.sampled=false;this.tracking=false;
    if(this.controller?.userData.xrSketchGrip?.object===this.held&&this.held)delete this.controller.userData.xrSketchGrip;
    if(this.held)this.w.view.disposeNode(this.held);
    this.held=null;this.controller=null;this.toolKey='';
  }
  pose(c,kind){
    const {gripObject:grip,xrHandContact:hand}=c.userData;
    if(!grip?.visible||!grip.parent)return false;
    const frame=grip.xrToolFrame||grip;
    frame.updateWorldMatrix(true,false);
    this.rotation.setFromRotationMatrix(this.inverse.extractRotation(frame.matrixWorld));
    this.origin.setFromMatrixPosition(frame.matrixWorld);
    if(hand&&shaftTool(kind)){
      if(!hand.pinchValid)return false;
      this.origin.setFromMatrixPosition(grip.matrixWorld);
      // The thumb/index midpoint locates the grip. The web locates the
      // back of the shaft. A third finger resolves roll for flat tips.
      if(hand.penWeb){
        const back=this.penBack.copy(hand.penWeb).applyMatrix4(grip.parent.matrixWorld).sub(this.origin);
        const across=this.penAcross;
        if(back.lengthSq()>.0004){
          back.normalize();
          const sign=this.controllerSide==='left'?-1:1;
          if(hand.penSupport)across.copy(hand.penSupport).applyMatrix4(grip.parent.matrixWorld).sub(this.origin).multiplyScalar(sign);
          else across.set(1,0,0).applyQuaternion(this.rotation);
          across.projectOnPlane(back);
          if(across.lengthSq()<.000025)across.set(1,0,0).applyQuaternion(this.rotation).projectOnPlane(back);
          if(across.lengthSq()>1e-6){
            across.normalize();this.penUp.crossVectors(back,across);
            this.rotation.setFromRotationMatrix(this.inverse.makeBasis(across,this.penUp,back));
          }
        }
        // Dampen small optical jitter only. Reset after tracking loss and
        // never drag the tool behind a quick hand movement or a hand swap.
        const now=performance.now(),travel=this.anchor.distanceTo(this.origin);
        if(this.steady&&this.tracking&&now-this.lastPose<80&&travel<.012){
          const mix=Math.max(.25,1-Math.exp(-(now-this.lastPose)/18),travel/.012);
          this.origin.lerp(this.anchor,1-mix);this.rotation.slerp(this.filtered,1-mix);
        }
        this.lastPose=now;this.tracking=true;this.filtered.copy(this.rotation);this.anchor.copy(this.origin);
      }
    }
    return true;
  }
  place(){
    const c=this.controller,kind=this.kind,w=this.w;
    if(!c||!kind||!this.pose(c,kind))return false;
    const key=kind+w.color+!!c.userData.xrHandContact;
    if(key!==this.toolKey){
      if(this.held)w.view.disposeNode(this.held);
      this.held=instrument(kind,w.color);
      this.held.traverse(o=>{o.raycast=()=>{};o.userData.editorRuntimeHelper=true;o.userData.editorNonCollidable=true;});
      if(!c.userData.xrHandContact)c.userData.xrSketchGrip=handPose(this.held,kind);
      else delete c.userData.xrSketchGrip;
      this.held.name='En mano · '+kind;
      w.view.group.add(this.held);this.toolKey=key;
    }
    const pen=this.held;
    this.tipPoint.copy(this.origin).sub(this.scratch.fromArray(pen.userData.gripCenter).applyQuaternion(this.rotation));
    pen.position.copy(this.tipPoint);pen.quaternion.copy(this.rotation);
    pen.visible=true;pen.updateMatrixWorld(true);
    return true;
  }
  tip(c){
    if(owner(c)!==this.controller||!this.held?.visible)return;
    return this.tipPoint.clone();
  }
  nearby(c){
    const w=this.w;
    if(!w.ctx.vrMode||!w.editable||w.inputBlocked||w.panelGesture||w.gesture||this.menu?.visible||w.monitorAddress?.mesh)return;
    const grip=c?.userData.gripObject;
    if(!grip?.visible||!grip.parent)return;
    grip.updateWorldMatrix(true,false);
    const origin=new V().setFromMatrixPosition(grip.matrixWorld);
    let best=.072,match;
    for(const [id,entry] of w.view.nodes){
      if(!entry.boardTools)continue;
      for(const tool of entry.boardTools){
        if(!tool.visible||!tool.userData.sketchTool||!w.canUseBoardTool(entry.item,tool.userData.workshopAction)||entry.bar?.mode!=='open'&&tool!==entry.bench?.tape)continue;
        let parent=tool.parent;
        while(parent?.visible)parent=parent.parent;
        if(parent)continue;
        const p=this.scratch.fromArray(tool.userData.gripCenter);
        tool.localToWorld(p);
        const distance=origin.distanceTo(p);
        if(distance>=best)continue;
        if(w.ctx.collisionWorld?.rayBlocked?.(origin,p,{ignore:[c,tool]}))continue;
        match={id,action:tool.userData.workshopAction};best=distance;
      }
    }
    return match;
  }
  pickup(c){
    const data=this.rows.find(d=>d.controller===owner(c));
    if(!valid(data)||!this.accepts(c))return false;
    c=data.controller;
    const match=this.nearby(c);
    if(!match)return false;
    this.bind(c);
    this.w.stationAction(match.action,match.id);
    this.closed.set(c,true);
    return true;
  }
  trigger(c){
    if(c?.userData?.xrDirectTouch)return;
    const button=this.rows.find(r=>r.controller===owner(c))?.inputSource?.gamepad?.buttons?.[0];
    if(button?.value>0)return Math.min(button.value,1);
  }
  sprayDistance(c,sample){
    const tip=this.tip(c);
    if(tip&&sample?.world)return tip.distanceTo(sample.world);
  }
  // Direct writing has a small contact threshold and a separate lift threshold.
  // A tracked nib never extrapolates a line through the back of the board.
  boardContact(){
    const w=this.w;
    if(this.method==='ray'||!['draw','erase'].includes(w.mode)||!this.held?.visible||this.kind==='spray')return;
    const started=this.contactToken,margin=started ? .018 :.006;
    for(const [id,entry] of w.view.nodes){
      if(!entry.boardTools||entry.bar?.mode!=='open'||!w.canDrawBoard(id)||started&&w.gesture?.boardId!==id)continue;
      const surface=entry.planes.find(p=>p.userData.workshopBoard);
      if(!surface?.visible)continue;
      surface.updateWorldMatrix(true,false);
      const p=this.scratch.copy(this.tipPoint).applyMatrix4(this.inverse.getInverse(surface.matrixWorld));
      const [width,height]=entry.item?.canvasFormat?entry.item.size:[2.4,1.4];
      if(Math.abs(p.x)>width/2||Math.abs(p.y)>height/2||p.z>margin||p.z<-.018)continue;
      const grip=this.origin.clone().applyMatrix4(this.inverse);
      if(grip.z<=0)continue;
      const point=p.clone().setZ(0).applyMatrix4(surface.matrixWorld);
      if(w.ctx.collisionWorld?.rayBlocked?.(this.origin,point,{ignore:[surface,this.controller]}))continue;
      const incidence=(grip.z-p.z)/(grip.distanceTo(p)||1);
      const load=THREE.Math.clamp((.006-p.z)/.016,0,1);
      return {object:surface,point,distance:this.origin.distanceTo(point),load,incidence};
    }
  }
  // Contact starts in the last 6 mm of the nib. Cast from the handle side
  // so a tip slightly inside the sculpture can still hit the front face.
  surfaceContact(){
    if(this.method==='ray'||!this.w.surfacePainting||!this.held?.visible||this.kind==='spray')return;
    const direction=new V(0,0,-1).applyQuaternion(this.rotation);
    const origin=this.tipPoint.clone().addScaledVector(direction,-.022);
    const hit=this.w.view.ink.pick({origin,direction});
    if(!hit||hit.normal.dot(direction)>-.08)return;
    const gap=origin.distanceTo(hit.world)-.022;
    if(gap>(this.contactToken ? .014 : .006))return;
    // Estimate bristle compression from tip penetration, not headset force.
    if(sketch.flexible(this.kind)){
      hit.incidence=-hit.normal.dot(direction);
      hit.load=THREE.Math.clamp((.006-gap)/.016,0,1);
    }
    return hit;
  }
  direct(){
    const w=this.w;
    if(this.contactToken&&w.gesture?.controller!==this.contactToken)this.contactToken=null;
    if(w.gesture&&!this.contactToken)return;
    const hand=this.controller?.userData.xrHandContact;
    // Opening a tracked hand should lift a pen, even while it still
    // intersects a canvas. Controller grips have no measured fingertip gap.
    const open=hand?.pinchDistance!=null&&!(hand.pinching||!shaftTool(this.kind)&&hand.grasping);
    this.contact=open?null:w.surfacePainting?this.surfaceContact():this.boardContact();
    // A sample must not become a mark on the next frame of the same touch.
    if(!this.contact)this.sampled=false;
    if(this.sampled)return;
    const surface=w.gesture?.sculpt?w.gesture.item.surface:w.gesture?.surface;
    if(this.contactToken&&surface&&this.contact?.id!==surface)this.contact=null;
    if(!this.contact&&this.contactToken){
      const token=this.contactToken;this.contactToken=null;
      w.release(token);return;
    }
    if(this.contact&&!this.contactToken){
      const token={controller:this.controller,userData:{xrDirectTouch:true},getTouchHit:()=>this.contact};
      this.sampled=!!w.pickingColor;
      w.press(token);
      if(w.gesture?.controller===token)this.contactToken=token;
    }
  }
  clearGuide(){
    const plane=this.overlay;
    if(plane){
      plane.parent?.remove(plane);plane.material.map.dispose();
      plane.geometry.dispose();plane.material.dispose();this.overlay=null;
    }
  }
  syncGuide(){
    const w=this.w;
    const photo=this.photoVisible&&this.reference;
    const entry=w.ctx.vrMode&&['draw','erase'].includes(w.mode)&&w.view?.nodes.get(w.selectedId);
    if(!entry||!(this.guide||this.mirror||photo)||!w.dom?.createElementNS){this.clearGuide();return;}
    if(this.overlay&&this.overlay.userData.entryId===w.selectedId&&this.lastPhoto===photo)return;
    this.clearGuide();
    const face=entry.planes.find(o=>o.userData.workshopBoard);
    if(!face)return;
    const [x,y]=entry.item.canvasFormat?entry.item.size:[2.4,1.4];
    const image=guideTexture(w.dom,x/y,this.guide,this.mirror,photo);
    const texture=new THREE.CanvasTexture(image);texture.encoding=THREE.sRGBEncoding;
    const material=new THREE.MeshBasicMaterial({map:texture,transparent:true,opacity:this.guideAlpha??.6,depthWrite:false,toneMapped:false});
    const plane=this.overlay=new THREE.Mesh(new THREE.PlaneBufferGeometry(x,y),material);
    this.lastPhoto=photo;plane.position.z=.0007;plane.raycast=()=>{};
    plane.userData={editorRuntimeHelper:true,editorNonCollidable:true,entryId:w.selectedId};
    face.add(plane);
  }
  tick(){
    const w=this.w,ctx=w.ctx;
    this.syncGuide();
    if(!ctx.vrMode||!w.editable||w.inputBlocked||ctx.voicePanelOpen||ctx.warehouseXR?.opened){
      if(this.menu?.visible)this.close();
      if(this.held||this.controller)this.detach();
      if(this.launcher.mesh)this.launcher.mesh.visible=false;
      return;
    }
    if(ctx.cameraRig&&ctx.raycontrol&&w.dom?.body)this.launcher.update();
    if(this.menu?.visible||w.monitorAddress?.mesh||w.panelGesture){
      if(this.held)this.held.visible=false;
      if(this.controller)this.detach();
      return;
    }
    if(this.waitForLift){
      if(this.rows.some(r=>r.controller.userData.xrHandContact?.pinching&&valid(r)))return;
      this.waitForLift=false;
    }
    for(const row of this.rows){
      if(!valid(row)||!this.accepts(row.controller))continue;
      const c=row.controller,hand=c.userData.xrHandContact;
      const closed=!!(hand?.pinching||hand?.grasping||row.inputSource.gamepad?.buttons?.[1]?.pressed);
      const start=closed&&!this.closed.get(c);
      this.closed.set(c,closed);
      if(start&&this.pickup(c))continue;
      // Some hand trackers provide joints but temporarily lose the pointing
      // ray. A physical pinch can still draw or set the tape hook in space.
      if(this.pinchToken?.controller===c&&!hand?.pinching){
        w.release(this.pinchToken);this.pinchToken=null;
      }
      if(start&&hand?.pinching&&c.visible===false&&!w.gesture&&!row.active&&!this.contactOnly&&
         (w.mode==='pen3d'||w.meter.active&&w.meter.free&&w.mode!=='dimensions')){
        this.bind(c);
        if(this.place()){
          this.pinchToken={controller:c,userData:{xrDirectTouch:true}};
          w.press(this.pinchToken);
        }
      }
    }
    if(!this.kind){if(this.controller)this.detach();return;}
    const current=this.rows.find(d=>d.controller===this.controller);
    if(this.controller&&!valid(current)){
      w.cancel(this.controller);this.detach();return;
    }
    if(!this.controller){
      const row=this.rows.find(d=>valid(d)&&d.inputSource.handedness===this.handedness)||(!this.side&&this.rows.find(valid));
      if(row)this.bind(row.controller);
    }
    if(!this.place()){
      if(this.controller){w.cancel(this.controller);this.detach();}
      return;
    }
    this.direct();
  }
  open(page){
    const w=this.w,ctx=w.ctx;
    if(!ctx.vrMode||!w.editable||w.inputBlocked||!w.view||!w.toolsLabel)return;
    w.cancel();w.monitorAddress?.close();w.paletteBoard=null;
    this.page=!w.sketchEnabled?'metro':!w.meterEnabled?'sketch':page||(w.meter.active?'metro':'sketch');
    if(!this.menu){
      const canvas=w.dom.createElement('canvas');canvas.width=W;canvas.height=H;
      this.d=canvas.getContext('2d');if(!this.d)return;
      const texture=w.view.texture(canvas);
      texture.generateMipmaps=false;texture.minFilter=THREE.LinearFilter;
      const mesh=this.menu=new THREE.Mesh(new THREE.PlaneBufferGeometry(.56,.56*H/W),
        new THREE.MeshBasicMaterial({map:texture,toneMapped:false,transparent:true,depthTest:false,depthWrite:false}));
      mesh.name='Sketch · Metro';mesh.renderOrder=10005;mesh.userData.editorRuntimeHelper=true;
      mesh.userData.editorNonCollidable=true;mesh.userData.workshopPalette=true;
      w.view.group.add(mesh);
    }
    const head=ctx.renderer?.xr?.getCamera?.(ctx.camera)||ctx.camera;
    const eye=head.getWorldPosition(new V()),toward=head.getWorldDirection(new V());
    toward.y=THREE.Math.clamp(toward.y,-.3,.15);
    this.menu.position.copy(eye).addScaledVector(toward.normalize(),.53);
    this.menu.position.y-=.08;
    this.menu.lookAt(eye);
    ctx.workshopToolActive=true;
    this.menu.visible=true;this.menu.updateMatrixWorld(true,false);
    if(this.held)this.held.visible=false;
    this.hovered=null;this.paint();w.syncControlTargets();
  }
  close(){
    if(!this.menu?.visible)return;
    this.menu.visible=false;
    this.waitForLift=this.rows.some(r=>r.controller.userData.xrHandContact?.pinching);
    this.w.ctx.workshopToolActive=this.w.mode!=='select';
    this.hovered=null;
    this.w.syncControlTargets();
  }
  region(hit){
    if(!this.menu?.visible||!hit?.uv||(hit.actualObject||hit.object)!==this.menu)return;
    const x=hit.uv.x*W,y=(1-hit.uv.y)*H;
    return this.regions.find(r=>x>=r.x&&x<=r.x+r.width&&y>=r.y&&y<=r.y+r.height);
  }
  hover(hit){
    const next=this.region(hit)?.key;
    if(this.hovered!==next){this.hovered=next;if(this.menu?.visible)this.paint();}
  }
  press(hit){
    const r=this.region(hit);
    if(!r)return;
    try{
      const pending=r.run();
      if(pending?.catch)pending.then(()=>{if(this.menu?.visible)this.paint();}).catch(error=>this.w.studio.message(error.message));
      if(this.menu.visible)this.paint();
    }catch(error){this.w.studio.message(error.message);}
  }
  paint(){
    const d=this.d,w=this.w,m=w.meter;
    const block=(x,y,w,h,r,stroke=false)=>{
      if(!d.roundRect)return stroke?d.strokeRect(x,y,w,h):d.fillRect(x,y,w,h);
      d.beginPath();d.roundRect(x,y,w,h,r);
      if(stroke)d.stroke();else d.fill();
    };
    d.clearRect?.(0,0,W,H);
    d.fillStyle='#0c2430';block(0,0,W,H,30);
    d.strokeStyle='#4b8386';d.lineWidth=3;block(3,3,W-6,H-6,28,true);
    d.textAlign='center';d.textBaseline='middle';
    this.regions=[];
    const row=(y,items,height=76)=>{
      const cell=(W-44)/items.length;
      items.forEach(([key,text,run,active,fill],i)=>{
        const x=24+i*cell,width=cell-6;
        d.fillStyle=fill||(active?'#99f0d4':y===20?'#16313d':key==='put'?'#483039':'#1c414f');
        block(x,y,width,height,fill?24:14);
        if(key===this.hovered||fill&&active){
          d.strokeStyle='#fff';d.lineWidth=5;block(x+3,y+3,width-6,height-6,fill?21:12,true);
        }
        d.fillStyle=active?'#102935':'#f1fffd';
        if(text){
          d.font='600 30px sans-serif';
          if(d.measureText(text).width>width-16)d.font='600 25px sans-serif';
          if(text.includes(' ')&&d.measureText(text).width>width-16&&height>=64){
            const words=text.split(' '),at=Math.ceil(words.length/2);
            d.fillText(words.slice(0,at).join(' '),x+width/2,y+height/2-14,width-12);
            d.fillText(words.slice(at).join(' '),x+width/2,y+height/2+14,width-12);
          }else d.fillText(text,x+width/2,y+height/2,width-12);
        }
        this.regions.push({key,x,y,width,height,run});
      });
    };
    const changeMode=mode=>{if(mode!==w.mode)w.setMode(mode);};
    const tab=name=>{
      this.page=name;
      if(name==='metro'&&!m.active)changeMode('distance');
      if(name==='sketch'&&!drawing(w.mode))changeMode(board?'draw':'pen3d');
    };
    const board=w.items.find(i=>i.kind==='board'&&i.id===w.selectedId)||w.items.find(i=>i.kind==='board'&&w.canDrawBoard(i.id));
    const note=w.shape==='note'&&!w.erasing;
    row(20,[w.sketchEnabled&&['sketch','Sketch',()=>tab('sketch'),this.page==='sketch'],w.meterEnabled&&['metro','Metro',()=>tab('metro'),this.page==='metro'],
      ['side','Mano · '+(this.handedness==='left'?'Izq.':'Der.'),()=>{
        if(this.page==='grip')this.page=this.previousPage;
        else{this.previousPage=this.page;this.page='grip';}
      },this.page==='grip'],['close','Cerrar',()=>this.close()]].filter(Boolean));
    if(this.page==='guides'){
      const tips={natural:'Natural',fine:'Afinada',uniform:'Uniforme'};
      row(110,Object.entries(tips).map(([k,name])=>['tip-'+k,'Punta '+name,()=>w.setTip(k),w.tipMode===k]));
      const options=[['','Sin guía'],['structure','Proporción'],['portrait','Rostro'],['values','Sombras'],
        ['perspective','Perspectiva'],['thirds','Tercios'],['grid','Cuadrícula']];
      const cells=options.map(([key,label])=>['guide-'+key,label,()=>{this.clearGuide();this.guide=key;},(this.guide||'')===key]);
      if(w.surfacePainting){
        const choices=Array.from({length:8},(_,i)=>['coat-layer-'+(i+1),'Capa '+(i+1),()=>w.setPaintLayer(i+1),w.paintLayer===i+1]);
        row(206,choices.slice(0,4));row(298,choices.slice(4));
        row(390,[['isolate','Aislar capa en mi vista',()=>{w.soloPaint=!w.soloPaint;},w.soloPaint]]);
        d.font='600 25px sans-serif';d.fillText('La capa 8 queda encima. El borrador solo afecta a la elegida.',W/2,552,W-58);
      }else if(board){
        row(206,cells.slice(0,4));row(298,cells.slice(4));
        row(390,[['mirror','Espejo',()=>{this.mirror=!this.mirror;this.clearGuide();},this.mirror],
          ...[.25,.55,.85].map(v=>['alpha-'+v,'Guía '+Math.round(100*v)+' %',()=>{this.guideAlpha=v;this.clearGuide();},this.guideAlpha===v])]);
        if(this.reference)row(482,[['photo','Foto privada',()=>{this.photoVisible=!this.photoVisible;},this.photoVisible],
          ['remove-photo','Quitar foto',()=>{this.reference=null;this.photoVisible=false;}]]);
        d.font='600 25px sans-serif';
        d.fillText(this.reference?'La foto y las guías son privadas.':'Carga la foto en Referencia → Usar en RV antes de entrar.',W/2,600,W-58);
        d.fillText('El espejo duplica el trazo en la obra. Las guías solo se ven en el lienzo.',W/2,651,W-58);
      }
      row(726,[['return','Volver',()=>tab('sketch')],['use','Pintar',()=>{if(board&&w.mode!=='pen3d')changeMode('draw');this.close();},true]],84);
      this.menu.material.map.needsUpdate=true;return;
    }
    if(this.page==='grip'){
      const caption=(text,y)=>{
        d.font='600 28px sans-serif';d.fillStyle='#b7e2dd';d.fillText(text,W/2,y,W-60);
      };
      caption('Mano que sostiene la herramienta',139);
      row(176,[['auto','Automática'],['left','Izquierda'],['right','Derecha']].map(([id,label])=>
        ['hand-'+id,label,()=>{this.detach();this.side=id==='auto'?null:id;this.controllerSide=null;},
          (this.side||'auto')===id]));
      const missing=this.side&&!this.rows.some(r=>r.inputSource?.handedness===this.side&&valid(r));
      caption(missing?'Mano sin seguimiento. Prueba Automática.':'La otra mano puede seguir usando el menú.',292);
      if(this.previousPage!=='metro'){
        caption('Contacto con el lienzo y la escultura',366);
        row(400,[['auto','Mixto'],['tip','Solo punta'],['ray','Solo rayo']].map(([id,label])=>
          ['method-'+id,label,()=>{this.method=id;},this.method===id]));
        caption(this.kind==='spray'?'Aerosol · usa el gatillo o la pinza para pulverizar.':
          this.method==='ray'?'Apunta y pulsa para trabajar a distancia.':
          this.method==='tip'?'Toca para pintar. Levanta la punta para terminar.':'Toca la superficie o usa el rayo a distancia.',514);
        row(556,[['steady','Estabilizar la pinza',()=>{this.steady=!this.steady;this.tracking=false;},this.steady],
          ['reset-grip','Restablecer',()=>{this.detach();this.steady=true;this.side=this.controllerSide=null;this.method='auto';}]]);
        caption('Con manos libres, junta el pulgar y el índice al pintar.',677);
      }
      row(726,[['return','Volver',()=>{this.page=this.previousPage;}],['use','Listo',()=>this.close(),true]],84);
      this.menu.material.map.needsUpdate=true;return;
    }
    const layer=w.activeLayer(board);
    if(this.page==='materials'&&w.surfacePainting){
      const kind=w.coating?.kind||'plain',preset=sketch.coatings[kind];
      const choices=Object.entries(sketch.coatings).map(([id,c])=>['coat-'+id,c.label,()=>w.setCoating(id),id===kind]);
      row(110,choices.slice(0,3));row(198,choices.slice(3));
      Object.entries(sketch.coatingFields).forEach(([key,label],i)=>{
        const value=w.coatingValue(key),adjust=n=>w.adjustCoating(key,n);
        row(286+i*88,[[key+'-','− 5 %',()=>adjust(value-.05)],
          [key,label+' '+Math.round(value*100)+' %',()=>adjust(preset[key]??sketch.finishes[w.finish][key]??0)],
          [key+'+','+ 5 %',()=>adjust(value+.05)]]);
      });
      row(726,[['return','Volver a Sketch',()=>tab('sketch')],
        ['sample-coat','Tomar tono',()=>{w.pickingColor=true;this.close();}],
        ['use','Usar',()=>this.close(),true]],84);
      this.menu.material.map.needsUpdate=true;return;
    }
    if(this.page==='layers'&&layer){
      const list=w.canvasLayers(board),index=list.indexOf(layer);
      const set=(key,v)=>w.editLayer('set',key,v);
      const blend=Object.keys(sketch.layers.blends);
      const next=delta=>w.chooseLayer(list[(index+delta+list.length)%list.length].id);
      const opacity=delta=>set('opacity',Math.min(1,Math.max(0,Math.round((layer.opacity+delta)*100)/100)));
      row(110,[['layer-prev','Anterior',()=>next(-1)],['layer-name',layer.name+' · '+(index+1)+' / '+list.length,()=>next(1),true],['layer-next','Siguiente',()=>next(1)]]);
      if(!w.canClearBoard(board.id)){
        row(198,[['layer-add','Nueva capa',()=>w.editLayer('add')],['paint-layer','Pintar',()=>changeMode('draw')]]);
        d.font='600 28px sans-serif';d.fillText('Las capas las organiza el autor o el anfitrión.',W/2,352,W-64);
        d.fillText(layer.locked?'Capa bloqueada':!layer.visible||!layer.opacity?'Capa oculta':'Puedes pintar en esta capa.',W/2,416,W-64);
      }else{
      row(198,[['layer-add','Nueva',()=>w.editLayer('add')],['layer-copy','Duplicar',()=>w.editLayer('duplicate')],
        index<list.length-1&&['layer-up','Subir',()=>w.editLayer('up')],index>0&&['layer-down','Bajar',()=>w.editLayer('down')],
        list.length>1&&!layer.locked&&['layer-remove','Eliminar',()=>w.editLayer('remove')]].filter(Boolean));
      row(286,[['layer-visible',layer.visible?'Visible':'Oculta',()=>set('visible',!layer.visible),layer.visible],
        ['layer-lock',layer.locked?'Bloqueada':'Editable',()=>set('locked',!layer.locked),layer.locked],
        ['layer-blend',sketch.layers.blends[layer.blend],()=>set('blend',blend[(blend.indexOf(layer.blend)+1)%blend.length])]]);
      row(374,[['opacity-dec','− 10 %',()=>opacity(-.1)],['opacity-reset','Opacidad '+Math.round(layer.opacity*100)+' %',()=>set('opacity',1)],['opacity-inc','+ 10 %',()=>opacity(.1)]]);
      row(462,[['paint-layer','Pintar',()=>w.setLayerMask(null),w.mode==='draw'],
        ['mask-hide','Ocultar con máscara',()=>w.setLayerMask('hide'),w.maskTool?.mode==='hide'],
        ['mask-reveal','Recuperar',()=>w.setLayerMask('reveal'),w.maskTool?.mode==='reveal']]);
      row(550,[['layer-mask',layer.maskEnabled?'Máscara activa':'Máscara en pausa',()=>set('maskEnabled',!layer.maskEnabled),layer.maskEnabled],
        ['layer-invert','Invertir',()=>set('inverted',!layer.inverted),layer.inverted],['layer-reset','Restablecer máscara',()=>w.editLayer('clearMask')]]);
      }
      row(638,[['undo','Deshacer',()=>w.undoInk()],['redo','Rehacer',()=>w.redoInk()]]);
      row(726,[['return','Volver a Sketch',()=>tab('sketch')],['use','Usar',()=>this.close(),true]],84);
      this.menu.material.map.needsUpdate=true;return;
    }
    if(this.page==='contact'&&board&&w.activePaint?.version===2){
      const p=w.activePaint,{profiles,presets,controls,media}=sketch.pigments;
      const defaults=profiles[p.kind];
      row(110,presets[p.kind].map(([label],i)=>['technique-'+i,label,()=>w.setMedium(p.kind,i)]));
      Object.keys(defaults).forEach((key,i)=>{
        const [label,min,max,unit]=controls[key];
        const adjust=delta=>{p[key]=Math.max(min,Math.min(max,p[key]+delta));};
        row(208+i*94,[[key+'-','−',()=>adjust(-5)],
          [key,label+' '+p[key]+unit,()=>{p[key]=defaults[key];}],
          [key+'+','+',()=>adjust(5)]]);
      });
      row(608,[['restore','Reiniciar '+media[p.kind].name,()=>w.setMedium(p.kind)]]);
      row(726,[['return','Volver a pintura',()=>tab('pigments')],['use','Pintar',()=>this.close(),true]],84);
      this.menu.material.map.needsUpdate=true;return;
    }
    if(this.page==='pigments'&&board){
      const p=w.activePaint,swatches=w.paletteMix;
      const media=Object.entries(sketch.pigments.media).map(([key,def])=>
        ['paint-'+key,def.name,()=>w.setMedium(key),key===p?.kind]);
      row(110,media.slice(0,5));row(198,media.slice(5));
      if(p){
        const fields=[['load','Carga'],['wet','Humedad'],['body','Cuerpo'],['drag','Fricción']];
        fields.forEach(([key,label],i)=>{
          if(!sketch.pigments.media[p.kind].seconds&&key==='wet'||key==='drag'&&p.kind==='ink')return;
          const adjust=delta=>{p[key]=Math.max(key==='load' ? .05:0,Math.min(1,Math.round(100*(p[key]+delta))/100));};
          row(286+69*i,[[key+'-','−',()=>adjust(-.1)],
            [key,label+' '+Math.round(100*p[key])+' %',()=>{p[key]=sketch.pigments.media[p.kind][key];}],
            [key+'+','+',()=>adjust(.1)]],60);
        });
        if(p.kind==='graphite'){
          row(355,Object.keys(sketch.pigments.grades).map(name=>['grade-'+name,name,()=>w.gradePencil(name)]),60);
        }
        row(562,[
          sketch.pigments.media[p.kind].seconds&&['mix-wet','Mezclar en húmedo',()=>{p.overDry=!p.overDry;},!p.overDry],
          ['reload','Recargar',()=>{p.load=1;}],['restore','Reiniciar',()=>w.setMedium(p.kind)]
        ].filter(Boolean),68);
      }
      row(643,[['mix-a','Actual → A',()=>{swatches.a=w.color;}],['a','',()=>{w.color=swatches.a;},false,swatches.a],
        ['mix-b','Actual → B',()=>{swatches.b=w.color;}],['b','',()=>{w.color=swatches.b;},false,swatches.b],
        ['ratio','B '+Math.round(swatches.ratio*100)+' %',()=>{swatches.ratio=((Math.round(swatches.ratio*10)+1)%11)/10;}],
        ['mix','',()=>{w.color=w.mixedColor;},w.color===w.mixedColor,w.mixedColor]],70);
      row(726,[['return','Volver a Sketch',()=>tab('sketch')],p?.version===2&&['contact','Técnica',()=>tab('contact')],
        ['mix-use','Usar mezcla',()=>{w.color=w.mixedColor;}],['use','Pintar',()=>this.close(),true]].filter(Boolean),84);
      this.menu.material.map.needsUpdate=true;return;
    }
    if(this.page==='library'&&!w.art.canImport)this.page='art';
    if(this.page==='library'){
      const pages=Math.max(1,Math.ceil(this.copies.length/4)),start=this.copyPage*4;
      d.fillStyle='#c2ede4';d.font='bold 32px sans-serif';
      d.fillText(this.copies.length?(w.roomId?'Compartir en la sala · ':'Mis copias · ')+(this.copyPage+1)+' / '+pages:'Aún no hay copias en esta sala',512,150);
      this.copies.slice(start,start+4).forEach((key,i)=>{
        const stamp=new Date(key[1]).toLocaleString('es-EC',{dateStyle:'short',timeStyle:'short'});
        row(198+i*96,[['copy-'+i,stamp+'  ·  '+key[3],async()=>{
          await w.art.reopen(key);this.close();
        }]],86);
      });
      if(pages>1)row(600,[['prev-copy','Anterior',()=>{this.copyPage=(this.copyPage+pages-1)%pages;}],
        ['next-copy','Siguiente',()=>{this.copyPage=(this.copyPage+1)%pages;}]]);
      row(726,[['return','Volver a Obras',()=>{this.page='art';}]],84);
      this.menu.material.map.needsUpdate=true;return;
    }
    if(this.page==='art'){
      const format=this.format||'landscape',art=w.art,targets=Array.from(art.targets());
      const target=targets.find(([id])=>id===this.artTarget)||targets.find(([id])=>id===art.current())||targets.at(-1);
      const move=step=>{this.artTarget=targets[(targets.indexOf(target)+step+targets.length)%targets.length]?.[0];};
      const caption=(text,y)=>{d.fillStyle='#c2ede4';d.font='bold 31px sans-serif';d.fillText(text,512,y,916);};
      caption('Nuevo lienzo · medidas en centímetros',143);
      row(180,formats.map(([key,size])=>[key,size.replace(' cm',''),()=>{this.format=key;},format===key]));
      row(276,[['canvas','Crear lienzo',async()=>{await art.create(format);this.close();},true],
        art.canImport&&['study',w.roomId?'Compartir paisaje':'Practicar con paisaje',async()=>{await art.openStudy();this.page='layers';}]].filter(Boolean));
      caption('Obra en esta sala',403);
      row(439,[['prev-art','Anterior',()=>move(-1)],['work',target?.[1]||'Sin pintura',()=>{if(target&&w.items.some(i=>i.id===target[0]&&i.canvasFormat)){art.focus(target[0]);this.close();}}],['next-art','Siguiente',()=>move(1)]]);
      const library=art.canImport&&['library',w.roomId?'Compartir copia':'Mis copias',async()=>{
        const generation=w.generation,copies=await art.list();
        if(!this.menu?.visible||this.page!=='art'||!art.canImport||generation!==w.generation)return;
        this.copies=copies;this.copyPage=0;this.page='library';
      }];
      if(target||library)row(538,[target&&['save-art','Guardar copia',async()=>{
        await art.save(target[0]);this.savedArt=target[0];if(this.menu?.visible)this.paint();
      },true],target&&['export-art','Descargar',()=>art.download(target[0])],library].filter(Boolean));
      caption(target&&this.savedArt===target[0]?'Copia guardada en este navegador':
        w.roomId?'El anfitrión puede compartir una copia editable':'Las copias se guardan en este navegador',660);
      row(726,[['return','Volver a Sketch',()=>tab('sketch')],['use','Usar',()=>this.close(),true]],84);
      this.menu.material.map.needsUpdate=true;return;
    }
    if(this.page==='metro'){
      row(126,Object.entries({distance:'Distancia',area:'Área',dimensions:'Cotas de objeto'}).map(([key,label])=>[key,label,()=>changeMode(key),w.mode===key]));
      row(232,['m','cm','mm'].map(unit=>[unit,unit,()=>{m.unit=unit;m.refresh();},m.unit===unit]));
      if(w.mode==='dimensions')row(336,[['object','Conjunto',()=>{m.part=false;},!m.part],['piece','Solo pieza',()=>{m.part=true;},m.part]]);
      else{
        row(336,[['ray','Rayo',()=>{m.free=false;},!m.free],['tip','Punta en el aire',()=>{m.free=true;},m.free],['snap','Imán a vértices',()=>m.cycle('snap'),m.snap]]);
        if(w.mode==='distance')row(438,['Libre','X','Y','Z'].map((label,i)=>['axis'+i,label,()=>{m.axis=i;m.refresh();},m.axis===i]));
        if(w.mode==='area')row(438,[['finish','Cerrar área · '+w.points.length+' puntos',()=>{if(!m.choice)return w.finishMeasure();}]]);
      }
      d.fillStyle='#a7f5de';d.font='bold 34px sans-serif';d.fillText(m.activeHint,512,565,920);
      if(m.choice)row(604,[['confirm-measure',m.action,()=>{this.close();return m.confirm();},true],
        ['cancel-measure','Cancelar',()=>m.discard()]]);
      else if(m.summary)d.fillText(m.summary,512,631,920);
    }else{
      row(110,[['guides',w.surfacePainting?'Capa 3D · '+w.paintLayer:'Guías y punta',()=>tab('guides')],['art','Obras',()=>{this.page='art';this.artTarget=null;this.savedArt=null;}],layer&&['layers','Capas',()=>{w.selectedId=board.id;if(!w.maskTool)changeMode('draw');this.page='layers';}],board&&['pigments','Pintura',()=>{changeMode('draw');this.page='pigments';}],['draw',board?.canvasFormat?'Lienzo':'Pizarra',()=>changeMode('draw'),w.mode==='draw'],['pen3d','Lápiz 3D',()=>w.setMode('pen3d'),w.mode==='pen3d'&&!w.erasing],['erase','Borrar',()=>w.useEraser(),w.erasing]].filter(Boolean));
      if(w.sculpting){
        const s=w.sculpt;
        const buttons=Object.entries(sketch.sculptTools).map(([key,[label]])=>['sculpt-'+key,label,()=>w.setSculpt(key),s.tool===key]);
        row(200,buttons.slice(0,3));row(292,buttons.slice(3));
        row(384,[['size-','− 5 mm',()=>w.adjustSculpt('width',-.005)],['size','Diámetro '+Math.round(s.width*1000)+' mm',()=>w.adjustTip(5)],['size+','+ 5 mm',()=>w.adjustSculpt('width',.005)]]);
        if(s.tool==='refine'){
          d.fillStyle='#b7e2dd';d.font='600 28px sans-serif';
          d.fillText('Un toque subdivide la zona para trabajar detalles.',512,512,930);
        }else row(476,[['force-','− 5 %',()=>w.adjustSculpt('strength',-.05)],['force','Fuerza '+Math.round(s.strength*100)+' %',()=>w.adjustTip(5)],['force+','+ 5 %',()=>w.adjustSculpt('strength',.05)]]);
        row(568,[['surface','Volver a pintar',()=>w.setSurfaceMode(true)],['clay','Arcilla',()=>w.toggleClay(),!!s.clay],['art-save','Guardar copia',async()=>{await w.art.save();w.studio.message('Copia guardada.');}]]);
        row(726,[['undo','Deshacer',()=>w.undoInk()],['redo','Rehacer',()=>w.redoInk()],['put','Soltar',()=>{this.close();w.setMode('select');}],['use','Usar',()=>this.close(),true]],84);
        this.menu.material.map.needsUpdate=true;return;
      }
      row(200,Object.entries(sketch.brushes).map(([key,label])=>[key,label,()=>{
        if(!board&&w.mode!=='pen3d')w.setMode('pen3d');
        w.setBrush(key);
      },drawing(w.mode)&&!w.erasing&&!note&&w.brush===key]));
      if(w.erasing){
        const e=w.eraser;
        row(292,w.maskTool?['hide','reveal'].map(key=>[key,key==='hide'?'Ocultar':'Recuperar',()=>w.setLayerMask(key),w.maskTool.mode===key]):
          [['rub','Frotar',()=>{e.whole=false;},!e.whole],['whole','Trazo completo',()=>{e.whole=true;},e.whole]]);
        for(const [i,field,label,step] of [[0,'width','Tamaño',.002],[1,'opacity','Intensidad',.1],[2,'hardness','Dureza',.1]]){
          const adjust=sign=>{e[field]=Math.round(1000*THREE.Math.clamp(e[field]+sign*step,field==='width' ? .001 :field==='opacity' ? .1 :0,field==='width' ? .12 :1))/1000;};
          if(!e.whole)row(384+i*92,[[field+'-','−',()=>adjust(-1)],[field,label+' '+(field==='width'?Math.round(e.width*1000)+' mm':Math.round(e[field]*100)+' %'),()=>adjust(1)],[field+'+','+',()=>adjust(1)]]);
        }
      }else{
      if(w.surfacePainting){
        row(292,[['surface','Superficie',()=>w.setSurfaceMode(true),true],['sculpt','Esculpir',()=>w.setSculpt(w.sculpt.tool)],['air','En el aire',()=>w.setSurfaceMode(false)],
          ['materials','Material · '+sketch.coatings[w.coating?.kind||'plain'].label,()=>tab('materials')]]);
        row(384,Object.entries(sketch.finishes).map(([key,f])=>[key,f.label,()=>w.setFinish(key),w.finish===key]));
      }else{
        row(292,Object.entries(sketch.shapes).filter(([key])=>key!=='note').map(([key,label])=>[key,label,()=>{
          if(!drawing(w.mode))changeMode('draw');w.setShape(key);
        },!note&&w.shape===key]));
        row(384,Object.entries(sketch.lines).map(([key,label])=>[key,label,()=>{w.line=key;},w.line===key]));
      }
      const spray=w.brush==='spray',step=spray ? .01:w.width<=.002 ? .0002:.001;
      const adjust=(field,amount)=>{w[field]=Math.round(10000*THREE.Math.clamp(w[field]+amount,field==='width' ? sketch.minWidth(w.brush) :.1,field==='width' ? sketch.maxWidth(w.brush) :1))/10000;};
      row(476,[['thinner','− '+(step*1000)+' mm',()=>adjust('width',-step)],['width',Math.round(w.width*10000)/10+' mm',()=>w.sketchSetting('width',board)],
        ['thicker','+ '+(step*1000)+' mm',()=>adjust('width',step)],['lighter','− 10 %',()=>adjust('opacity',-.1)],['opacity',Math.round(w.opacity*100)+' %',()=>w.sketchSetting('opacity',board)],
        ['darker','+ 10 %',()=>adjust('opacity',.1)]]);
      const swatches=note?sketch.papers:sketch.colors;
      for(let i=0;i<swatches.length;i+=8)row(568+i/8*68,swatches.slice(i,i+8).map(color=>[color,'',()=>{if(note)w.paper=color;else w.color=color;},color===(note?w.paper:w.color),color]),58);
      if(note)row(636,[['new','Nueva nota',()=>{w.note=null;w.noteText='Nota';}],['edit','Editar texto',()=>this.note(board)]],58);
      }
    }
    const bottom=[['undo','Deshacer',()=>m.active?m.undo():w.undoInk()],['put','Soltar',()=>{this.close();w.setMode('select');}]];
    if(this.page==='sketch')bottom.splice(1,0,['redo','Rehacer',()=>w.redoInk()]);
    if(this.page==='sketch'&&w.mode==='pen3d'&&!w.surfacePainting)bottom.unshift(['surface','Superficie',()=>w.setSurfaceMode(true)]);
    if(this.page==='metro'&&w.mode==='distance')bottom.unshift(['new-measure','Nueva',()=>m.path.restart()]);
    if(this.page==='sketch'&&board&&!board.canvasFormat&&w.mode!=='pen3d')bottom.unshift(['note','Nota',()=>this.note(board)]);
    bottom.push(['use','Usar',()=>{
      if(this.page==='sketch'&&!drawing(w.mode))changeMode(board?'draw':'pen3d');
      if(this.page==='metro'&&!m.active)changeMode('distance');
      this.close();
    },true]);
    row(726,bottom,84);
    this.menu.material.map.needsUpdate=true;
  }
  note(board){
    if(!board)return;
    this.close();this.w.selectedId=board.id;
    this.w.sketchSetting('note',board);
  }
  clear(){
    this.detach();this.launcher.releaseResources();
    this.waitForLift=false;this.copies=null;
    this.clearGuide();this.reference=null;this.mirror=this.photoVisible=false;this.guide='';
    if(this.menu)this.w.view.disposeNode(this.menu);
    this.menu=null;this.d=null;this.regions=[];this.closed=new WeakMap();
  }
}
