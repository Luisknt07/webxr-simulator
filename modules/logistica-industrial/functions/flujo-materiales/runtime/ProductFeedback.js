import * as THREE from 'three';
const HELD_COLOR='#50d9ff', RELEASE_COLOR='#42e4a4', PLACEMENT_COLOR='#ffd34a';
const RELEASE_SECONDS=.18, MAX_BINDINGS=16, MAX_MESHES=32, MAX_EDGE_VERTICES=16000, OUTLINE_MARGIN=.006;
function helperFlags(object){Object.defineProperties(object.userData,{editorRuntimeHelper:{value:true,configurable:true},editorHelper:{value:true,configurable:true},editorNonCollidable:{value:true,configurable:true}});object.raycast=()=>{};return object;}
function within(object,parent){for(let node=object;node;node=node.parent)if(node===parent)return true;return false;}
function visible(object){for(let node=object;node;node=node.parent)if(!node.visible)return false;return true;}
function lineMaterial(color,opacity=.9,depthTest=true){return new THREE.LineBasicMaterial({color,transparent:true,opacity,depthWrite:false,depthTest,toneMapped:false});}

/** Local guides borrow the real product geometry. They never edit authored
 * materials, collision envelopes or ownership, and dispose only their resources. */
export default class ProductFeedback {
 constructor(ctx){this.ctx=ctx||{};this.bindings=new Map();this.scratch=new THREE.Box3();this.disposed=false;this.root=helperFlags(new THREE.Group());this.root.name='Guía de manipulación';this.root.matrixAutoUpdate=false;if(this.ctx.scene)this.ctx.scene.add(this.root);}
 shape(object){
  object.updateWorldMatrix(true,true);const inverse=new THREE.Matrix4().getInverse(object.matrixWorld),meshes=[],positions=[],point=new THREE.Vector3();
  const visit=node=>{
   const data=node.userData||{},productRoot=node===object&&data.editorCollisionBody===true;if(!node.visible||!productRoot&&(data.editorHelper||data.editorRuntimeHelper))return;
   const geometry=!data.editorGeometryReplaced&&node.geometry,materials=Array.isArray(node.material)?node.material:[node.material];
   if(node.isMesh&&geometry&&geometry.attributes&&geometry.attributes.position&&!/Plane/.test(geometry.type)&&meshes.length<MAX_MESHES&&materials.some(m=>m&&m.visible!==false&&m.opacity!==0)){
    const matrix=new THREE.Matrix4().multiplyMatrices(inverse,node.matrixWorld),edges=new THREE.EdgesGeometry(geometry,28),attribute=edges.attributes.position;
    if(attribute&&positions.length/3+attribute.count<=MAX_EDGE_VERTICES){for(let i=0;i<attribute.count;i++){point.fromBufferAttribute(attribute,i).applyMatrix4(matrix);positions.push(point.x,point.y,point.z);}meshes.push({geometry,matrix});}edges.dispose();
   }node.children.forEach(visit);
  };visit(object);const geometry=new THREE.BufferGeometry();geometry.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));return{geometry,meshes};
 }
 shell(shape,material){return shape.meshes.map(part=>{const mesh=helperFlags(new THREE.Mesh(part.geometry,material));mesh.matrixAutoUpdate=false;mesh.matrix.copy(part.matrix);return mesh;});}
 hold(object){
  const scene=this.ctx.scene;if(this.disposed||!scene||!object||!object.isObject3D||object===scene||!within(object,scene))return false;let entry=this.bindings.get(object);
  if(!entry){if(this.bindings.size>=MAX_BINDINGS){const flash=Array.from(this.bindings.values()).find(e=>!e.held);if(!flash)return false;this.remove(flash.object);}
   const shape=this.shape(object),helper=helperFlags(new THREE.LineSegments(shape.geometry,lineMaterial(HELD_COLOR,.95)));helper.name='Contorno del objeto sostenido';helper.matrixAutoUpdate=false;helper.renderOrder=20;
   const heldFillMaterial=new THREE.MeshBasicMaterial({color:HELD_COLOR,transparent:true,opacity:.075,depthWrite:false,depthTest:true,side:THREE.DoubleSide,polygonOffset:true,polygonOffsetFactor:-1,polygonOffsetUnits:-1,toneMapped:false});this.shell(shape,heldFillMaterial).forEach(mesh=>helper.add(mesh));
   entry={object,helper,shape,heldFillMaterial,bounds:new THREE.Box3(),held:true,remaining:0};this.bindings.set(object,entry);this.root.add(helper);
  }entry.held=true;entry.remaining=0;entry.helper.material.color.set(HELD_COLOR);entry.helper.material.opacity=.95;entry.heldFillMaterial.color.set(HELD_COLOR);entry.heldFillMaterial.opacity=.075;this.update(0);return true;
 }
 release(object){const entry=this.bindings.get(object);if(!entry||!entry.held)return false;this.placement(object,null);entry.held=false;entry.remaining=RELEASE_SECONDS;entry.helper.material.color.set(RELEASE_COLOR);entry.heldFillMaterial.color.set(RELEASE_COLOR);entry.helper.material.opacity=.95;this.update(0);return true;}
 makeDestination(entry){
  const destination=entry.destination=helperFlags(new THREE.LineSegments(entry.shape.geometry,lineMaterial(PLACEMENT_COLOR,.8,false)));destination.name='Holograma del objeto en su destino';destination.matrixAutoUpdate=false;destination.renderOrder=21;
  entry.fillMaterial=new THREE.MeshBasicMaterial({color:PLACEMENT_COLOR,transparent:true,opacity:.14,depthWrite:false,depthTest:false,side:THREE.DoubleSide,toneMapped:false});this.shell(entry.shape,entry.fillMaterial).forEach(mesh=>destination.add(mesh));this.root.add(destination);
  entry.surfaceBounds=new THREE.Box3();entry.surface=helperFlags(new THREE.Box3Helper(entry.surfaceBounds,PLACEMENT_COLOR));Object.assign(entry.surface.material,{transparent:true,opacity:.65,depthWrite:false,toneMapped:false});entry.surface.name='Huella del destino';this.root.add(entry.surface);
  const geometry=new THREE.BufferGeometry();geometry.setAttribute('position',new THREE.Float32BufferAttribute(new Float32Array(6),3));geometry.setAttribute('lineDistance',new THREE.Float32BufferAttribute(new Float32Array(2),1));entry.connector=helperFlags(new THREE.Line(geometry,new THREE.LineDashedMaterial({color:PLACEMENT_COLOR,dashSize:.045,gapSize:.025,transparent:true,opacity:.7,depthWrite:false,depthTest:false,toneMapped:false})));entry.connector.name='Lleva el objeto a este destino';this.root.add(entry.connector);
  entry.arrow=helperFlags(new THREE.Mesh(new THREE.ConeBufferGeometry(.016,.05,6),new THREE.MeshBasicMaterial({color:PLACEMENT_COLOR,depthWrite:false,depthTest:false,toneMapped:false})));this.root.add(entry.arrow);
  const dom=this.ctx.document||(typeof document!=='undefined'?document:null),canvas=dom&&dom.createElement('canvas'),context=canvas&&canvas.getContext('2d');
  if(context){canvas.width=512;canvas.height=128;entry.labelCanvas=canvas;entry.labelContext=context;entry.labelTexture=new THREE.CanvasTexture(canvas);entry.labelTexture.minFilter=THREE.LinearFilter;entry.labelTexture.generateMipmaps=false;entry.label=helperFlags(new THREE.Sprite(new THREE.SpriteMaterial({map:entry.labelTexture,transparent:true,depthTest:false,depthWrite:false,toneMapped:false})));entry.label.scale.set(.8,.2,1);entry.label.name='Instrucción de colocación';this.root.add(entry.label);}
 }
 placement(object,candidate){
  const entry=this.bindings.get(object);if(this.disposed||!entry||!entry.held)return false;entry.placement=candidate||null;
  if(!candidate||!candidate.bounds||candidate.bounds.isEmpty()){entry.placement=null;for(const key of ['destination','surface','connector','arrow','label'])if(entry[key])entry[key].visible=false;return true;}
  if(!entry.destination)this.makeDestination(entry);const ready=!!candidate.snapped,color=ready?RELEASE_COLOR:PLACEMENT_COLOR;
  if(candidate.matrix)entry.destination.matrix.copy(candidate.matrix);else{const current=new THREE.Box3().setFromObject(object).getCenter(new THREE.Vector3()),delta=candidate.bounds.getCenter(new THREE.Vector3()).sub(current);entry.destination.matrix.copy(object.matrixWorld);entry.destination.matrix.elements[12]+=delta.x;entry.destination.matrix.elements[13]+=delta.y;entry.destination.matrix.elements[14]+=delta.z;}
  entry.destination.matrixWorldNeedsUpdate=true;entry.destination.material.color.set(color);entry.destination.material.opacity=ready ? .95 : .7;entry.fillMaterial.color.set(color);entry.fillMaterial.opacity=ready ? .2 : .12;
  entry.surfaceBounds.copy(candidate.bounds);entry.surfaceBounds.max.y=entry.surfaceBounds.min.y+.004;entry.surfaceBounds.min.y-=.004;entry.surfaceBounds.expandByScalar(.018);entry.surface.material.color.set(color);
  const from=entry.bounds.getCenter(new THREE.Vector3()),to=candidate.bounds.getCenter(new THREE.Vector3()),direction=to.clone().sub(from),distance=direction.length(),points=entry.connector.geometry.attributes.position,lengths=entry.connector.geometry.attributes.lineDistance;points.setXYZ(0,from.x,from.y,from.z);points.setXYZ(1,to.x,to.y,to.z);points.needsUpdate=true;lengths.setX(0,0);lengths.setX(1,distance);lengths.needsUpdate=true;entry.connector.geometry.computeBoundingSphere();entry.connector.material.color.set(color);
  if(distance>.001){direction.divideScalar(distance);entry.arrow.position.copy(to).addScaledVector(direction,-.065);entry.arrow.quaternion.setFromUnitVectors(new THREE.Vector3(0,1,0),direction);}entry.arrow.material.color.set(color);
  const shown=this.runtimeVisible()&&visible(object)&&(!candidate.target||within(candidate.target,this.ctx.scene)&&visible(candidate.target));entry.destination.visible=entry.surface.visible=shown;entry.connector.visible=entry.arrow.visible=shown&&distance>.08;
  if(entry.label){
   const text=ready?(candidate.kind==='container'?'Suelta para colocar dentro':'Suelta para colocar'):candidate.kind==='container'?'Lleva el objeto al interior de la caja':candidate.record&&candidate.record.components&&candidate.record.components.processor?'Lleva la pieza al punto de entrada':'Acerca el objeto al holograma';
   if(entry.labelText!==text+color){entry.labelText=text+color;const c=entry.labelContext;c.clearRect(0,0,512,128);c.fillStyle='#102b38';c.fillRect(0,0,512,128);c.fillStyle=color;c.fillRect(0,0,6,128);c.font='bold 23px Arial';c.fillStyle='#effffb';c.textAlign='center';c.fillText(text,258,50,488);c.font='19px Arial';c.fillStyle=color;c.fillText(ready?'Posición válida':candidate.target&&candidate.target.name||'Alinea y acerca para confirmar',258,89,488);entry.labelTexture.needsUpdate=true;}
   entry.label.position.set(to.x,candidate.bounds.max.y+.14,to.z);entry.label.visible=shown;
  }return true;
 }
 runtimeVisible(){const editor=this.ctx.editor;if(editor&&editor.active&&!this.ctx.vrMode)return false;return !(editor&&editor.simulation&&editor.simulation.running===false);}
 measure(entry){
  const object=entry.object;object.updateWorldMatrix(true,true);entry.bounds.makeEmpty();
  const visit=node=>{const data=node.userData||{},productRoot=node===object&&data.editorCollisionBody===true;if(!node.visible||!productRoot&&(data.editorHelper||data.editorRuntimeHelper))return;const geometry=!data.editorGeometryReplaced&&node.geometry,materials=Array.isArray(node.material)?node.material:node.material?[node.material]:[];if(geometry&&(!materials.length||materials.some(m=>m&&m.visible!==false&&m.opacity!==0))){if(geometry.boundingBox)this.scratch.copy(geometry.boundingBox);else if(geometry.attributes&&geometry.attributes.position)this.scratch.setFromBufferAttribute(geometry.attributes.position);else this.scratch.makeEmpty();if(!this.scratch.isEmpty())entry.bounds.union(this.scratch.applyMatrix4(node.matrixWorld));}node.children.forEach(visit);};visit(object);
  if(entry.bounds.isEmpty()||!entry.bounds.min.toArray().concat(entry.bounds.max.toArray()).every(Number.isFinite))return false;entry.bounds.expandByScalar(OUTLINE_MARGIN);return true;
 }
 update(delta=0){
  if(this.disposed)return;const elapsed=typeof delta==='number'&&Number.isFinite(delta)?Math.max(0,Math.min(delta,.25)):0,scene=this.ctx.scene,runtime=this.ctx.editor&&this.ctx.editor.simulation;this.root.visible=this.runtimeVisible();
  this.bindings.forEach(entry=>{
   if(!scene||!within(entry.object,scene)){this.remove(entry.object);return;}
   if(entry.held&&runtime&&runtime.products instanceof Map){const product=runtime.products.get(entry.object);if(!product||!product.heldBy)this.release(entry.object);else if(product.heldBy.userData&&product.heldBy.userData.sharedRemoteGrab){this.remove(entry.object);return;}}
   if(!entry.held){entry.remaining=Math.max(0,entry.remaining-elapsed);if(entry.remaining<=.000001){this.remove(entry.object);return;}entry.helper.material.opacity=.95*entry.remaining/RELEASE_SECONDS;entry.heldFillMaterial.opacity=.075*entry.remaining/RELEASE_SECONDS;}
   entry.helper.visible=this.root.visible&&visible(entry.object)&&this.measure(entry);entry.helper.matrix.copy(entry.object.matrixWorld);entry.helper.matrixWorldNeedsUpdate=true;if(entry.held&&entry.placement)this.placement(entry.object,entry.placement);
  });
  if(scene&&scene.updateWorldMatrix){scene.updateWorldMatrix(true,false);this.root.matrix.getInverse(scene.matrixWorld);this.root.matrixWorldNeedsUpdate=true;this.root.updateMatrixWorld(true);}
 }
 remove(object){
  const entry=this.bindings.get(object);if(!entry)return false;this.bindings.delete(object);const geometries=new Set([entry.helper.geometry]),materials=new Set([entry.helper.material,entry.heldFillMaterial,entry.fillMaterial]);
  for(const key of ['helper','destination','surface','connector','arrow','label']){const helper=entry[key];if(!helper)continue;this.root.remove(helper);if(helper.geometry&&key!=='label')geometries.add(helper.geometry);if(helper.material)materials.add(helper.material);}
  geometries.forEach(g=>g.dispose());materials.forEach(m=>{if(m)m.dispose();});if(entry.labelTexture)entry.labelTexture.dispose();return true;
 }
 dispose(){if(this.disposed)return;Array.from(this.bindings.keys()).forEach(o=>this.remove(o));if(this.root.parent)this.root.parent.remove(this.root);this.disposed=true;}
}
