'use strict';
const THREE=require('three');

// One lightweight surface: no scene capture, blur pass, stand or opaque shell.
// Preserve the full rectangular UV domain used by mouse, hand and XR controls.
function roundedShape(width,height,radiusX,radiusY=radiusX){
 const rx=Math.min(radiusX,width/2),ry=Math.min(radiusY,height/2),x=-width/2,y=-height/2,s=new THREE.Shape();
 s.moveTo(x+rx,y);s.lineTo(x+width-rx,y);s.quadraticCurveTo(x+width,y,x+width,y+ry);s.lineTo(x+width,y+height-ry);s.quadraticCurveTo(x+width,y+height,x+width-rx,y+height);s.lineTo(x+rx,y+height);s.quadraticCurveTo(x,y+height,x,y+height-ry);s.lineTo(x,y+ry);s.quadraticCurveTo(x,y,x+rx,y);
 return s;
}
function outline(width,height,radiusX,radiusY){
 const points=roundedShape(width,height,radiusX,radiusY).getPoints(8);
 if(points[0].equals(points[points.length-1]))points.pop();
 return points;
}
function geometry(width=1,height=1,radius=Math.min(width,height)*.045){
 const r=Math.min(radius,width/2,height/2),g=new THREE.ShapeBufferGeometry(roundedShape(width,height,r),8);
 const p=g.attributes.position,uv=g.attributes.uv,outline=[];
 for(let i=0;i<p.count;i++){
  uv.setXY(i,p.getX(i)/width+.5,p.getY(i)/height+.5);
  outline.push(new THREE.Vector2(p.getX(i),p.getY(i)));
 }
 g.userData.spatialPanelOutline=outline;
 uv.needsUpdate=true;
 return g;
}
function round(d,x,y,w,h,r,fill,stroke){
 d.fillStyle=fill;r=Math.min(r,w/2,h/2);
 if(!d.quadraticCurveTo||!d.fill){d.fillRect(x,y,w,h);return;}
 d.beginPath();d.moveTo(x+r,y);d.lineTo(x+w-r,y);d.quadraticCurveTo(x+w,y,x+w,y+r);d.lineTo(x+w,y+h-r);d.quadraticCurveTo(x+w,y+h,x+w-r,y+h);d.lineTo(x+r,y+h);d.quadraticCurveTo(x,y+h,x,y+h-r);d.lineTo(x,y+r);d.quadraticCurveTo(x,y,x+r,y);d.closePath();d.fill();if(stroke){d.strokeStyle=stroke;d.lineWidth=1;d.stroke();}
}
function paint(d,w,h,options={}){
 if(d.clearRect)d.clearRect(0,0,w,h);
 let fill=options.fill||'rgba(25,36,54,.82)';
 if(!options.fill&&d.createLinearGradient){fill=d.createLinearGradient(0,0,w,h);fill.addColorStop(0,'rgba(61,76,97,.88)');fill.addColorStop(.48,'rgba(29,42,61,.83)');fill.addColorStop(1,'rgba(17,29,46,.8)');}
 round(d,1,1,w-2,h-2,options.radius||Math.min(w,h)*.055,fill,options.stroke||'rgba(224,240,255,.32)');
}
function material(map,options={}){return new THREE.MeshBasicMaterial(Object.assign({map,toneMapped:false,transparent:true,depthTest:true,depthWrite:false},options));}
const {SpatialPanelFrame,SpatialPanelGrip,rotationGrip,handle:gripHandle,hitHandle,panelControl} = require('./SpatialPanelGrip.cjs');

const windowControls = [
  {id:'move', label:'Mover', icon:'✥', handle:{kind:'move'}},
  {id:'rotate', label:'Girar', icon:'↻', handle:{kind:'rotate'}},
  {id:'align', label:'Alinear', icon:'⊡'},
  {id:'minimize', label:'Minimizar', icon:'−', mode:'minimized'},
  {id:'close', label:'Cerrar', icon:'×', mode:'closed'}
];
const resizableControls = [...windowControls.slice(0, 2),
  {id:'resize', label:'Cambiar tamaño', icon:'⤢', handle:{kind:'resize'}}, ...windowControls.slice(2)];

class SpatialPanelBar {
  constructor({document,frame,faces,content=faces,title,width,height,x=0,y,z,resizable=false}) {
    this.frame = frame;
    this.mount = frame.parent;
    this.content = content;
    this.title = title.length > 34 ? title.slice(0,33) + '…' : title;
    this.x = x;
    this.y = y;
    this.width = width;
    this.actions = resizable ? resizableControls : windowControls;
    this.shown = true;
    this.restoreAtMount = true;
    this.interactive = true;
    this.hovers = new Map();
    const canvas = this.canvas = document.createElement('canvas');
    canvas.width = 1024;
    canvas.height = 256;
    this.drawing = canvas.getContext('2d');
    this.texture = new THREE.CanvasTexture(canvas);
    this.texture.encoding = THREE.sRGBEncoding;
    this.texture.minFilter = THREE.LinearFilter;
    this.texture.generateMipmaps = false;
    this.geometry = geometry(width,height,height*.32);
    this.hintGeometry = geometry(width*.4,height*.61,height*.18);
    // The lower atlas row holds the bar, the upper left holds the hover label.
    const barUV = this.geometry.attributes.uv, hintUV = this.hintGeometry.attributes.uv;
    for (let i=0; i<barUV.count; i++) barUV.setY(i,barUV.getY(i)*.5);
    for (let i=0; i<hintUV.count; i++) hintUV.setXY(i,hintUV.getX(i)*.4,.5+hintUV.getY(i)*.5);
    this.material = material(this.texture,{side:faces.length === 1 ? THREE.DoubleSide : THREE.FrontSide});
    this.planes = faces.map(face => {
      const plane = new THREE.Mesh(this.geometry,this.material);
      plane.name = 'PanelControlBar';
      plane.quaternion.copy(face.quaternion);
      plane.position.copy(face.position).add(new THREE.Vector3(0,0,.003).applyQuaternion(face.quaternion));
      if (z !== undefined) plane.position.z = z;
      Object.assign(plane.userData,{editorRuntimeHelper:true,editorNonCollidable:true});
      return plane;
    });
    this.hints = this.planes.map(plane => {
      const hint = new THREE.Mesh(this.hintGeometry,this.material);
      hint.name = 'PanelControlHint';
      hint.position.set(0,height*.94,.006);
      hint.visible = false;
      hint.raycast = () => {};
      Object.assign(hint.userData,{editorRuntimeHelper:true,editorNonCollidable:true});
      plane.add(hint);
      return hint;
    });
    this.setMode('open');
  }

  setMode(mode) {
    if (mode === this.mode) return;
    this.mode = mode;
    const open = mode === 'open', closed = mode === 'closed';
    const atMount = closed && this.restoreAtMount;
    const actions = open ? this.actions :
      [{id:'restore',label:(closed ? 'Abrir ' : 'Restaurar ') + this.title,mode:'open'}];
    this.hovers.clear();
    for (const plane of this.planes) {
      plane.userData.spatialPanelControls = actions;
      plane.position.x = open ? this.x : 0;
      plane.position.y = atMount ? 0 : this.y;
      const parent = atMount ? this.mount : this.frame;
      if (plane.parent !== parent) parent.add(plane);
      plane.updateWorldMatrix(true,false);
    }
    this.updateVisibility();
    this.paint();
  }

  setView(shown, interactive) {
    if (this.shown === shown && this.interactive === interactive) return;
    this.shown = shown;
    this.interactive = interactive;
    this.updateVisibility();
  }

  updateVisibility() {
    const showContent = this.shown && (this.mode === 'open' || !this.interactive);
    for (const part of this.content) part.visible = showContent;
    const showBar = this.shown && this.interactive && (this.mode !== 'closed' || this.restoreAtMount);
    for (const plane of this.planes) plane.visible = showBar;
  }

  activate(action, grip) {
    if (action.mode) this.setMode(action.mode);
    else if (action.id === 'align') grip.align();
    else return false;
    return true;
  }

  hover(action, controller) {
    const id = action?.id;
    if (this.hovers.get(controller) === id) return;
    if (id) this.hovers.set(controller,id);
    else this.hovers.delete(controller);
    this.paint();
  }

  paint() {
    const d = this.drawing;
    const actions = this.planes[0].userData.spatialPanelControls;
    const hovered = new Set(this.hovers.values());
    const hintIndex = this.mode === 'open' ? actions.findIndex(action => hovered.has(action.id)) : -1;
    for (const hint of this.hints) {
      hint.visible = hintIndex >= 0;
      if (hint.visible) hint.position.x = this.width * ((hintIndex+.5)/actions.length-.5);
    }
    if (!d) return;
    const height = this.canvas.height / 2;
    const width = this.canvas.width;
    const cell = width / actions.length;
    d.clearRect?.(0,0,this.canvas.width,this.canvas.height);
    d.setTransform?.(1,0,0,1,0,height);
    paint(d,width,height,{radius:35,fill:'rgba(16,39,48,.94)',stroke:'rgba(159,222,210,.62)'});
    actions.forEach(({id,label,icon},index) => {
      const x = (index + .5) * cell;
      const active = hovered.has(id);
      if (active) round(d,index*cell+7,7,cell-14,height-14,25,'#275c65');
      d.textAlign = 'center';
      d.textBaseline = 'middle';
      d.fillStyle = id === 'close' && active ? '#ffc9bf' : '#ecf8f6';
      d.font = (icon ? '600 65px' : '600 39px') + ' Arial, sans-serif';
      d.fillText(icon || label,x,height/2,cell-26);
    });
    d.setTransform?.(1,0,0,1,0,0);
    if (hintIndex >= 0) {
      const hintWidth = this.canvas.width*.4;
      paint(d,hintWidth,height,{radius:22,fill:'rgba(16,39,48,.97)',stroke:'rgba(159,222,210,.65)'});
      d.fillStyle = '#ecf8f6';
      d.font = '600 46px Arial, sans-serif';
      d.fillText(actions[hintIndex].label,hintWidth/2,height/2,hintWidth-24);
    }
    this.texture.needsUpdate = true;
  }

  dispose() {
    for (const plane of this.planes) plane.parent?.remove(plane);
    this.geometry.dispose();
    this.hintGeometry.dispose();
    this.material.dispose();
    this.texture.dispose();
    this.canvas.width = this.canvas.height = 0;
  }
}

module.exports={geometry,outline,round,paint,material,SpatialPanelFrame,SpatialPanelGrip,SpatialPanelBar,rotationGrip,gripHandle,hitHandle,panelControl,paintSafetySign:require('./SafetySigns.cjs').paint};
