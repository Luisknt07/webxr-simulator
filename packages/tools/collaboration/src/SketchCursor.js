import {Raycaster,Vector3} from 'three';
import sketch from '../shared/sketch.cjs';
// Screen-space tools share one high-DPI surface, including on the enlarged
// sheet. The local origin is always the nib, hook or eraser contact point.
const tipX=14,tipY=106;
function paintTool(canvas,kind,ink,load){
  const d=canvas.getContext('2d');
  d.setTransform(2,0,0,2,0,0);
  d.clearRect(0,0,152,144);
  d.save();d.translate(tipX,tipY);
  const gradient=(y,h,...colors)=>{
    const g=d.createLinearGradient(0,y,0,y+h);
    colors.forEach((c,i)=>g.addColorStop(i/(colors.length-1),c));return g;
  };
  const steel=gradient(-6,12,'#687883','#faffff','#95a6ad','#36414d','#9eafb5');
  const dark=gradient(-7,14,'#1a1e25','#4c606d','#263640','#0b1a27');
  const white=gradient(-7,14,'#bcbfb9','#ffffff','#edf1ed','#9faaa9');
  const gloss=gradient(-7,14,'#0004','#fff6','#fff0','#0005');
  function shape(color,...p){
    d.beginPath();d.moveTo(p[0],p[1]);
    for(let i=2;i<p.length;i+=2)d.lineTo(p[i],p[i+1]);
    d.closePath();d.fillStyle=color;d.fill();
  }
  function box(x,y,w,h,c,r=0){
    d.fillStyle=c;
    if(!r||!d.roundRect){d.fillRect(x,y,w,h);return;}
    d.beginPath();d.roundRect(x,y,w,h,r);d.fill();
  }
  function disk(x,y,r,c){
    d.fillStyle=c;d.beginPath();d.arc(x,y,r,0,Math.PI*2);d.fill();
  }
  if(kind==='tape'){
    // Extended blade. The downturned end of the hook is the datum.
    d.rotate(-.39);
    box(1,-10,44,9,'#ffc338');box(1,-10,44,2,'#ffe995');
    for(let n=4;n<=36;n+=3)box(n,-9,1,n%5===0?6:3,'#342927');
    box(0,-13,3,13,steel,1);box(3,-7,7,3,'#566a77',1);
    box(33,-44,47,47,'#132b35',11);
    box(35,-43,40,42,gradient(-43,42,'#ffe08b','#ffa719','#bc6012'),10);
    box(41,-46,18,4,'#364957',2);box(38,-4,35,5,'#172c37',2);
    disk(55,-22,17,'#ffd04e');disk(55,-22,14,dark);disk(55,-22,11,'#154453');
    d.fillStyle='#fff9d8';d.font='bold 11px Arial';d.textAlign='center';d.fillText('m',55,-18);
  }else if(kind==='note'){
    d.rotate(-.16);box(0,-47,46,47,ink,2);
    box(0,-47,46,8,'#6c44121f');box(6,-32,30,2,'#18343a88');box(6,-24,21,2,'#18343a88');
    shape('#fff9',33,0,46,-13,33,-13);
  }else if(kind==='erase'){
    d.rotate(-.56);
    shape('#263940',0,0,0,-12,42,-12,42,0);
    shape('#67cdbb',0,-12,13,-25,55,-25,42,-12);
    shape('#1c786d',42,0,42,-12,55,-25,55,-14);
    box(0,-12,42,6,'#36a997',1);box(0,-5,42,2,'#53626c');
  }else if(kind==='spray'){
    d.rotate(-.61);
    // Show the mist only while spraying. Leave the contact point visible.
    if(load){
      const plume=d.createLinearGradient(0,0,26,0);
      plume.addColorStop(0,ink+'00');plume.addColorStop(1,ink+'99');
      shape(plume,0,-7*load,26,-1,26,1,0,7*load);
    }else{
      disk(0,0,2.4,'#fff');disk(0,0,1.5,ink);
    }
    box(26,-6,9,12,dark,2);box(26,-3,4,6,ink);
    shape(steel,34,-6,41,-13,44,-13,44,13,41,13,34,6);
    box(42,-14,57,28,gradient(-14,28,'#769196','#eef4ed','#98a8aa','#32424f'),4);
    box(46,-14,47,28,ink);box(46,-14,47,28,gradient(-14,28,'#0005','#fff7','#fff0','#0007'));
    box(51,-14,4,28,'#0c203877');box(94,-14,3,28,steel,1);
  }else{
    d.rotate(-.74);
    if(kind==='pencil'){
      shape('#efc68f',0,0,15,-4.4,15,4.4);
      shape(ink,0,0,6,-1.8,6,1.8);
      box(14,-4.5,86,9,'#da8d18');box(14,-4,86,2.5,'#ffe292');box(14,-1.6,86,3.3,'#f8b728');
      box(14,2,86,2.5,'#a65318');box(91,-4.5,6,9,ink);box(97,-5,10,10,steel,1);
      for(const x of [99,104])box(x,-5,1,10,'#4b535a99');
      box(107,-4.4,9,8.8,'#ef8989',2);
    }else if(kind==='brush'||kind==='oil'){
      d.save();
      d.scale(1-.14*load,.68+.64*load);
      if(kind==='oil'){
        box(0,-6,24,12,'#814925',2);box(0,-6,14,12,ink,1);
        for(let i=-4;i<6;i+=2)box(0,i,16,1,'#fff5');
      }else{
        shape('#643121',0,0,15,-5.4,24,-4,24,4,15,5.4);
        shape(ink,0,0,13,-4.9,11,0,15,5.2);
      }
      d.restore();
      box(20,-5,20,10,steel,1);box(24,-5,1,10,'#252f36');box(37,-5,1,10,'#252f36');
      shape(gradient(-5,10,'#094536','#62bd9e','#117659','#0f423b'),40,-4.5,64,-5,112,-2,116,0,112,2,64,5,40,4.5);
    }else{
      const broad=kind==='highlight';
      if(broad)shape(ink,0,0,3,-5,10,-5,10,4,3,4);
      else shape(ink,0,0,4,-2.4,10,-2.5,10,2.5,4,2.4);
      box(9,-5,10,10,dark,2);box(16,-6.5,8,13,ink,2);
      box(23,-7,58,14,broad?ink:white,2);if(broad)box(23,-7,58,14,gloss);
      box(28,-7,4,14,ink);box(33,-7,1,14,dark);
      box(42,-3,22,2,'#1d384b');box(42,1,15,1,'#385260');
      box(79,-7,21,14,ink,3);box(79,-7,21,14,gloss,3);
      box(79,-7,2,14,dark);box(65,-8,30,2,ink,1);
    }
  }
  d.restore();
}

export default class SketchCursor{
  constructor(panel){
    this.panel=panel;this.w=panel.w;this.win=this.w.dom.defaultView;
  }
  sample(e,position){
    if(e.isPrimary===false||this.w.ctx.vrMode)return;
    if(e.type==='blur'||e.type==='pointercancel'||e.type==='pointerout'&&!e.relatedTarget&&e.pointerType!=='touch'){
      this.last=null;this.away=true;this.hide();return;
    }
    if(e.type==='pointerout')return;
    const target=this.panel.sheet?.canvas||this.w.ctx.renderer?.domElement;
    if(e.target!==target){
      if(e.pointerType!=='touch'){this.away=true;this.hide();}
      return;
    }
    this.away=false;
    this.last={target,x:e.clientX,y:e.clientY,touch:e.pointerType==='touch',down:e.buttons===1,
      virtual:position && {x:position.x,y:position.y}};
    this.snapped=null;
  }
  snap(world){
    const w=this.w;
    this.snapped=world?.clone().project(w.ctx.camera);
  }
  hide(){
    if(!this.target)return;
    this.target.classList.remove('sk-tool-target');
    this.target=null;this.canvas.hidden=true;this.feedback.hidden=true;this.ring.hidden=true;
    this.w.dom.body.classList.remove('sk-tool-visible');
  }
  diameter(x,y,target){
    const w=this.w,p=this.panel,rect=target.getBoundingClientRect();
    if(w.erasing&&w.eraser.whole||w.pickingColor)return 11;
    if(p.sheet)return w.tipWidth*rect.width/(p.sheet.entry.item.size?.[0]||2.4);
    const camera=w.ctx.camera;
    if(!camera?.isPerspectiveCamera)return 12;
    const ray=this.aim ||= new Raycaster();
    ray.setFromCamera({x:2*(x-rect.left)/rect.width-1,y:1-2*(y-rect.top)/rect.height},camera);
    const face=w.view.nodes.get(w.selectedId)?.planes?.find(o=>o.userData.workshopBoard);
    const world=w.surfacePainting?w.view.ink.pick(ray.ray)?.world:face&&ray.intersectObject(face)[0]?.point;
    if(!world)return 10;
    const scale=w.surfacePainting?1:face.getWorldScale(new Vector3()).x;
    const depth=-world.clone().applyMatrix4(camera.matrixWorldInverse).z;
    return w.tipWidth*scale*rect.height*camera.projectionMatrix.elements[5]/(2*Math.max(.01,depth));
  }
  tick(){
    const panel=this.panel,w=this.w,ctx=w.ctx;
    const kind=panel.wall?'spray':w.meter.active?'tape':w.erasing?'erase':
      w.mode==='draw'&&w.shape==='note'?'note':['draw','pen3d'].includes(w.mode)?w.brush:null;
    const target=panel.sheet?.canvas||ctx.renderer?.domElement;
    const locked=!!ctx.desktopLook?.isLocked&&!panel.sheet;
    if(panel.exploring||!kind||!target||ctx.vrMode||w.inputBlocked||!w.editable||panel.sheet?.pan||
      (this.away&&!locked)||w.dom.hidden||w.panelGesture)return this.hide();
    const p=this.last?.target===target?this.last:null;
    if(panel.sheet&&!p)return this.hide();
    const ink=kind==='note'?w.paper:w.color;
    if(!this.canvas){
      const el=this.canvas=w.dom.createElement('canvas');
      el.width=304;el.height=288;el.className='sk-tool-cursor';
      el.setAttribute('aria-hidden','true');w.dom.body.appendChild(el);
      this.feedback=w.dom.createElement('output');
      this.feedback.className='sk-tip-reading';this.feedback.hidden=true;
      w.dom.body.appendChild(this.feedback);
      this.ring=w.dom.createElement('i');this.ring.className='sk-rub-ring';this.ring.hidden=true;
      w.dom.body.appendChild(this.ring);
    }
    const el=this.canvas;
    if(this.target!==target){
      this.hide();this.target=target;target.classList.add('sk-tool-target');
      w.dom.body.classList.add('sk-tool-visible');el.hidden=false;
    }
    const g=w.gesture;
    const level=kind==='spray'?(g?.spread?.at(-1)??(p?.down?1:0)):
      kind==='oil'||kind==='brush'?g?.pressure?.at(-1)??0:0;
    const load=Math.round(level*12)/12;
    if(this.key!==kind+ink+load){
      this.key=kind+ink+load;el.dataset.tool=kind;paintTool(el,kind,ink,load);
    }
    let x=p?.x,y=p?.y;
    const snap=(kind==='tape' && this.snapped) || (locked && p?.virtual);
    if(!p||locked||snap){
      const r=target.getBoundingClientRect();
      x=r.left+(1+(snap?.x||0))*r.width/2;y=r.top+(1-(snap?.y||0))*r.height/2;
    }
    const left=x>this.win.innerWidth-98||x>98&&ctx.handedness==='left';
    const scale=(p?.touch?1.13:1)*(p?.down ? .94 : 1);
    const angle=panel.wall?panel.wallTilt:w.erasing?w.eraser.angle:['draw','pen3d'].includes(w.mode)&&kind!=='note'?w.brushTilt:0;
    // On flat paper use the painting footprint itself as a sight. Its major
    // axis is relative to the canvas, unaffected by left-handed toolbar flips.
    const nib=!panel.wall&&!w.pickingColor&&w.activePaint?.version===2&&panel.sheet?w.activePaint:null;
    const precision=!!(kind==='erase'||(w.pickingColor||w.sculpting)&&!panel.wall||nib);
    if(this.ring.hidden===precision)this.ring.hidden=!precision;
    if(el.hidden!==precision)el.hidden=precision;
    if(precision){
      if(!this.lastAim||performance.now()-this.lastAim>35||this.size!==w.tipWidth){
        this.lastAim=performance.now();this.size=w.tipWidth;
        this.dia=this.diameter(x,y,target);
      }
      const force=nib?sketch.footprint(kind,g?.pressure?.at(-1)):1;
      const dia=Math.min(1024,Math.max(3,this.dia*force));
      this.ring.style.width=dia+'px';
      this.ring.style.height=Math.max(3,dia*(nib?.flat??100)/100)+'px';
      this.ring.style.transform='translate3d('+x+'px,'+y+'px,0) translate(-50%,-50%) rotate('+(nib?.angle??0)+'deg)';
    }
    const transform='translate3d('+(x-tipX)+'px,'+(y-tipY)+'px,0) scale('+(left?-scale:scale)+','+(y<98?-scale:scale)+') rotate('+(angle*.45)+'deg)';
    const visible=this.feedbackUntil>performance.now()&&panel.canAdjust(this.w.dom.activeElement);
    if(this.feedback.hidden===visible)this.feedback.hidden=!visible;
    if(visible){
      const label=w.sculpting?Math.round(w.tipWidth*1000)+' mm · '+Math.round(w.sculpt.strength*100)+' %':
        nib?.angle!=null?'Canto '+nib.angle+'° · '+Math.round(w.tipWidth*10000)/10+' mm':
        (panel.wall?'Muro '+panel.wallWidth:Math.round(w.tipWidth*10000)/10+' mm')+' · '+angle+'°';
      if(this.feedback.textContent!==label)this.feedback.textContent=label;
      const px=Math.min(this.win.innerWidth-119,Math.max(4,x-55)),py=y<98?y-43:y+22;
      this.feedback.style.transform='translate3d('+px+'px,'+Math.max(5,Math.min(this.win.innerHeight-39,py))+'px,0)';
    }
    if(transform!==this.transform){el.style.transform=transform;this.transform=transform;}
  }
  dispose(){this.hide();this.canvas?.remove();this.feedback?.remove();this.ring?.remove();}
}
