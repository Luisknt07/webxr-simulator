import * as THREE from 'three';
import {clock} from './PackingChallengeTablet.js';

// The origin is the middle of the handle. The pressure roller is the contact
// point for both the physical hand and the desktop drag.
export const rollerTip = new THREE.Vector3(0, -.016, -.075);

function makeDispenser() {
  const group = new THREE.Group();
  group.name = 'Dispensador de cinta de embalaje';
  const steel = new THREE.MeshStandardMaterial({color:0x465961, metalness:.55, roughness:.38});
  const grip = new THREE.MeshStandardMaterial({color:0x246d69, roughness:.8});
  const amber = new THREE.MeshStandardMaterial({color:0xcb9050, roughness:.43});
  const core = new THREE.MeshStandardMaterial({color:0xcfb798, roughness:.92});
  const roll = (inner, outer, width, material) => {
    const section = [[inner,-width/2],[outer,-width/2],[outer,width/2],[inner,width/2],[inner,-width/2]];
    const mesh = new THREE.Mesh(new THREE.LatheBufferGeometry(section.map(([r,y]) => new THREE.Vector2(r,y)),32),material);
    mesh.rotation.z = -Math.PI/2;
    mesh.position.set(0,.058,.018); group.add(mesh); return mesh;
  };
  roll(.017,.022,.053,core); roll(.022,.050,.051,amber).name='Rollo de cinta';
  const handle = new THREE.Mesh(new THREE.CylinderBufferGeometry(.016,.019,.105,12),grip);
  handle.name='Empuñadura del dispensador';handle.rotation.x = -.24; group.add(handle);
  group.handle=handle;
  const side = new THREE.BoxBufferGeometry(.005,.024,.094);
  for (const x of [-.030,.030]) {
    const arm = new THREE.Mesh(side,steel);
    arm.position.set(x,.021,-.031); arm.rotation.x = -.53; group.add(arm);
  }
  const roller = new THREE.Mesh(new THREE.CylinderBufferGeometry(.015,.015,.065,16),grip);
  roller.rotation.z = Math.PI/2; roller.position.copy(rollerTip); roller.position.y += .015; group.add(roller);
  return group;
}

const labels = {
  scan:'Escanear', pack:'Tomar producto', insert:'Colocar dentro', fold:'Cerrar solapas', tape:'Tomar cinta',
  pallet:'Tomar caja', stack:'Colocar aquí', deliver:'Entregar aquí'
};

export default class PackingWorkbenchView {
  constructor(terminal,root,sheet) {
    this.terminal = terminal;
    this.group = new THREE.Group(); root.add(this.group);
    this.group.name = 'Reloj y útiles de la mesa de empaque';
    this.group.userData.editorRuntimeHelper = true;
    this.boardSurface = sheet(terminal.dom,1024,384);
    this.tagSurface = sheet(terminal.dom,512,96);
    this.board = new THREE.Mesh(new THREE.PlaneBufferGeometry(.83,.31125),new THREE.MeshBasicMaterial({
      map:this.boardSurface?.texture, side:THREE.DoubleSide, toneMapped:false
    }));
    this.board.name = 'Cronómetro del reto de empaque'; this.group.add(this.board);
    this.board.position.set(-.09,.54,-.94);
    this.tool = makeDispenser(); this.group.add(this.tool);
    this.tapeRoll = this.tool.getObjectByName('Rollo de cinta');
    this.dock = new THREE.Object3D(); this.group.add(this.dock);
    this.dock.position.set(-1.04,.048,.03); this.dock.rotation.y = -.62;
    this.tag = new THREE.Sprite(new THREE.SpriteMaterial({map:this.tagSurface?.texture,transparent:true,depthWrite:false,toneMapped:false}));
    this.tag.scale.set(.31,.058,1); this.tag.visible = false;
    this.group.add(this.tag);
    this.preview = new THREE.Mesh(new THREE.BoxBufferGeometry(1,1,1),new THREE.MeshBasicMaterial({color:0xe9ad5e}));
    this.group.add(this.preview); this.preview.visible = false;
    this.group.traverse(node => Object.assign(node.userData,{editorRuntimeHelper:true,editorNonCollidable:true}));
    this.eye = new THREE.Vector3(); this.vec = new THREE.Vector3(); this.right = new THREE.Vector3();
    this.world = new THREE.Matrix4(); this.rotation = new THREE.Quaternion();
    this.tagScale = new THREE.Vector3();
    this.scale = new THREE.Vector3(1,1,1);
    this.park();
  }
  anchor(point,yaw) {
    const parent = this.group.parent;
    parent.updateWorldMatrix(true,false);
    this.rotation.setFromAxisAngle(this.right.set(0,1,0),yaw);
    this.group.matrixAutoUpdate = false;
    this.group.matrix.getInverse(parent.matrixWorld).multiply(this.world.compose(point,this.rotation,this.scale));
    this.group.updateWorldMatrix(false,true);
  }
  park() {
    this.tool.position.copy(this.dock.position); this.tool.quaternion.copy(this.dock.quaternion);
    this.tool.matrixAutoUpdate = true;
    this.preview.visible = false;
  }
  hold(matrix) {
    this.tool.matrixAutoUpdate = false;
    this.tool.matrix.getInverse(this.group.matrixWorld).multiply(matrix);
    this.tool.updateWorldMatrix(false,true);
  }
  tip(target) { return this.tool.localToWorld(target.copy(rollerTip)); }
  showStrip(product,lid,start,end) {
    const mesh = this.preview;
    const length = Math.abs(end-start)*lid.run;
    mesh.visible = length > .001;
    if (!mesh.visible) return;
    this.vec.set(lid.left+(end+start)*lid.run/2,lid.tapeY+lid.strip.scale.y*2,lid.strip.position.z);
    this.world.makeScale(length,lid.strip.scale.y,lid.tapeWidth).setPosition(this.vec);
    mesh.matrixAutoUpdate = false;
    mesh.matrix.getInverse(this.group.matrixWorld).multiply(product.object.matrixWorld).multiply(this.world);
    mesh.updateWorldMatrix(false,false);
  }
  guide(state,toolHeld,near,feedback) {
    this.tapeRoll.visible = state.tapeRemaining !== 0;
    const t = this.terminal, cam = t.ctx.vrMode && t.ctx.renderer.xr?.getCamera?.(t.ctx.camera) || t.ctx.camera;
    cam.getWorldPosition(this.eye);
    const eyeLocal = this.group.worldToLocal(this.vec.copy(this.eye));
    this.board.rotation.y = Math.atan2(eyeLocal.x-this.board.position.x,eyeLocal.z-this.board.position.z);
    const title = state.step === 'start' ? 'Iniciar reto' : state.phase === 'completed' ? 'Reto completado' : 'Reto de empaque';
    let instruction = feedback || state.instruction;
    const needReader = state.step === 'scan' && !t.scannerEquipped;
    if (!feedback && state.step === 'start') instruction = t.ctx.vrMode ? 'Apunta al reloj y selecciona para empezar.' : 'Haz clic en el reloj para empezar.';
    if (!feedback && needReader) instruction = this.readerOnBench ? 'Toma el lector de la mesa y apunta a la etiqueta de un producto.' : 'Activa el lector en la tableta y apunta a una etiqueta.';
    if (!feedback && state.step === 'tape' && toolHeld) instruction = t.ctx.vrMode ? 'Apoya el rodillo en un extremo y pásalo por la junta.' : 'Mantén el clic y arrastra por la junta, de borde a borde.';
    if (!feedback && state.step === 'pack' && !t.ctx.vrMode && t.scannerEquipped) instruction = 'Vuelve a pulsar el producto leído para tomarlo.';
    const time = clock(state.elapsed), counts = state.phase === 'ready' ? state.requiredBoxes+' cajas de '+state.unitsPerBox+' unidades' : state.palletized+' / '+state.requiredBoxes+' cajas en el pallet';
    const signature = [title,time,state.targetSeconds,counts,instruction].join('|');
    if (this.boardSurface && signature !== this.drawn) {
      this.drawn = signature;
      const {ctx,texture} = this.boardSurface;
      ctx.fillStyle = '#162b34'; ctx.fillRect(0,0,1024,384);
      ctx.fillStyle = '#79ddbe'; ctx.fillRect(0,0,12,384);
      ctx.font = 'bold 48px sans-serif'; ctx.fillText(title,38,71,590);
      ctx.font = 'bold 72px monospace'; ctx.textAlign = 'right'; ctx.fillStyle = '#fff'; ctx.fillText(time,984,81);
      ctx.font = '32px sans-serif'; ctx.fillStyle = '#bee4da'; ctx.fillText('Meta '+clock(state.targetSeconds),984,132);
      ctx.textAlign = 'left'; ctx.fillText(counts,38,132);
      ctx.fillStyle = '#375059'; ctx.fillRect(38,160,948,2);
      ctx.fillStyle = '#fff'; ctx.font = 'bold 48px sans-serif';
      let line = '', y = 235;
      for (const word of instruction.split(' ')) {
        const next = line ? line+' '+word : word;
        if (line && ctx.measureText(next).width > 940) {ctx.fillText(line,38,y,940); line = word; y += 55;}
        else line = next;
      }
      if (line) ctx.fillText(line,38,y,940);
      texture.needsUpdate = true;
    }
    const challenge = t.runtime.packingChallenge, product = challenge.product(state.targetId);
    let target = product?.object || t.runtime.records.get(state.targetId)?.object;
    let label = labels[state.step];
    if (needReader && this.readerOnBench?.visible) { target = this.readerOnBench; label = 'Tomar lector'; }
    if (state.step === 'tape' && !toolHeld) target = this.tool;
    if (state.step === 'tape' && toolHeld) label = 'Junta de la caja';
    this.tag.visible = !!(target?.parent && label && this.tagSurface);
    if (!this.tag.visible) return;
    // Offset horizontally in the viewer's frame so the opening and barcode stay clear.
    const box = product && target === product.object ? product.bounds : null;
    const p = box ? target.localToWorld(box.getCenter(this.vec)) : target.getWorldPosition(this.vec);
    if (!near && p.distanceToSquared(this.eye) > 5*5) { this.tag.visible = false; return; }
    cam.getWorldQuaternion(this.rotation);
    this.right.set(1,0,0).applyQuaternion(this.rotation); this.right.y = 0; this.right.normalize();
    const radius = box ? box.getSize(this.eye).multiply(target.getWorldScale(this.tagScale)).length()*.48 : .08;
    p.addScaledVector(this.right,Math.min(.55,radius)+.16); p.y += .05;
    this.tag.position.copy(this.group.worldToLocal(p));
    if (this.tagText === label) return;
    this.tagText = label;
    const {ctx,texture} = this.tagSurface;
    ctx.fillStyle = '#19343e'; ctx.fillRect(0,0,512,96); ctx.fillStyle = '#80e2c3'; ctx.fillRect(0,0,10,96);
    ctx.fillStyle = '#fff'; ctx.textAlign = 'center'; ctx.font = 'bold 48px sans-serif'; ctx.fillText(label,256,65,477);
    texture.needsUpdate = true;
  }
}
