import MeasurePath from './MeasurePath.js';
import * as THREE from 'three';
import schema from '../shared/workshop.cjs';

const V=THREE.Vector3;
const modes={distance:'Distancia',area:'Área',dimensions:'Objeto'};
const axes=['Libre','X','Y','Z'], units=['m','cm','mm'];
const axisNames=['Ancho','Alto','Fondo'];
const ink=['#087dbb','#088568','#a05219'];
const vector=p=>new V().fromArray(p);
const number=(n,places)=>n.toFixed(places).replace('.',',');
export function measurementText(value,unit='m',area=false){
  const scale={m:1,cm:100,mm:1000}[unit];
  const places=area?(unit==='m'?4:unit==='cm'?1:0):unit==='m'?3:unit==='cm'?1:0;
  return number(value*scale**(area?2:1),places)+' '+unit+(area?'²':'');
}
const visible=o=>o.visible!==false&&!o.userData.editorGeometryReplaced&&!o.userData.editorHelper&&
  (o.userData.workshopId||!o.userData.editorRuntimeHelper&&!o.userData.editorNonCollidable)&&!o.userData.workshopBillboard;
function physical(o){
  if(!o.isMesh || !o.geometry || o.material?.visible===false || o.material?.opacity===0)return false;
  if(o.userData.workshopAction || o.userData.spatialPanelControls || o.userData.spatialPanelHandle)return false;
  return true;
}
function meshFrame(mesh,instanceId){
  const matrix=mesh.matrixWorld.clone();
  if(mesh.isInstancedMesh && Number.isInteger(instanceId)){
    if(instanceId<0||instanceId>=mesh.count)throw Error('La instancia ya no está disponible.');
    const local=new THREE.Matrix4();
    if(mesh.getMatrixAt)mesh.getMatrixAt(instanceId,local);
    else local.fromArray(mesh.instanceMatrix.array,16*instanceId);
    matrix.multiply(local);
  }
  return matrix;
}
// Measure the rendered vertices along the object's own axes. A world AABB
// overestimates the size of a rotated rack. Local units retain all parent scales.
export function dimensionPoints(hit,limit,part=false){
  const leaf=hit.actualObject||hit.object;
  let root=leaf;
  if(!part&&!leaf.userData.workshopBenchPart&&!leaf.isInstancedMesh&&!leaf.userData.workshopBoard&&!leaf.userData.workshopBrowserScreen){
    for(let o=leaf;o&&o!==limit&&!o.isScene;o=o.parent){
      if(o.userData.workshopId || o.userData.editorId || o.userData.editorDescriptor){
        root=o;
        if(o.userData.editorId || o.userData.editorDescriptor || !o.parent?.userData.workshopId)break;
      }
    }
  }
  if(leaf.isInstancedMesh && !Number.isInteger(hit.instanceId))throw Error('Selecciona una pieza individual.');
  root.updateWorldMatrix(true,true);
  const frame=meshFrame(root,hit.instanceId);
  const x=new V().setFromMatrixColumn(frame,0).normalize();
  const z=new V().crossVectors(x,new V().setFromMatrixColumn(frame,1)).normalize();
  const y=new V().crossVectors(z,x);
  if(!x.lengthSq()||!y.lengthSq())throw Error('El objeto no tiene escala medible.');
  const rigid=new THREE.Matrix4().makeBasis(x,y,z).setPosition(new V().setFromMatrixPosition(frame));
  const inverse=new THREE.Matrix4().getInverse(rigid);
  const box=new THREE.Box3(),p=new V();
  function expand(mesh,index){
    const geom=mesh.geometry,positions=geom.attributes?.position;
    const matrix=new THREE.Matrix4().multiplyMatrices(inverse,meshFrame(mesh,index));
    if(positions){
      const from=geom.drawRange?.start||0;
      const end=Math.min(geom.index?.count??positions.count,from+(geom.drawRange?.count??Infinity));
      const indexed=!!geom.index&&(from!==0||end<geom.index.count);
      const count=indexed?end:geom.index?positions.count:end;
      for(let i=indexed||!geom.index?from:0;i<count;i++){
        p.fromBufferAttribute(positions,indexed?geom.index.getX(i):i);
        box.expandByPoint(p.applyMatrix4(matrix));
      }
    }else for(const v of geom.vertices||[])box.expandByPoint(p.copy(v).applyMatrix4(matrix));
  }
  function visit(o){
    if(!visible(o))return;
    if(physical(o)){
      if(o.isInstancedMesh && o!==leaf){
        for(let i=0;i<o.count;i++)expand(o,i);
      }else expand(o,o===leaf?hit.instanceId:undefined);
    }
    if(!o.userData.workshopBoard&&!o.userData.workshopBrowserScreen)for(const child of o.children)visit(child);
  }
  visit(root);
  if(box.isEmpty()||!Number.isFinite(box.getSize(p).length()))throw Error('Elige una superficie visible.');
  return [-1,0,1,2].map(i=>{
    const v=box.min.clone();
    if(i>=0)v.setComponent(i,box.max.getComponent(i));
    return v.applyMatrix4(rigid).toArray();
  });
}

function snapVertex(hit,radius){
  const m=hit.object,attr=m.geometry?.attributes?.position;
  if(!hit.face || (!attr&&!m.geometry?.vertices))return;
  const transform=meshFrame(m,hit.instanceId);
  let best=radius,point;
  for(const index of [hit.face.a,hit.face.b,hit.face.c]){
    const v=attr?new V().fromBufferAttribute(attr,index):m.geometry.vertices[index].clone();
    const dist=v.applyMatrix4(transform).distanceTo(hit.point);
    if(dist<best){best=dist;point=v;}
  }
  return point;
}

function ticks(positions,a,b,normal,offset){
  const direction=b.clone().sub(a),length=direction.length();
  if(length<.0001)return;
  direction.normalize();
  const shift=normal.clone().multiplyScalar(offset);
  const start=a.clone().add(shift),end=b.clone().add(shift);
  const push=(u,v)=>positions.push(u.x,u.y,u.z,v.x,v.y,v.z);
  push(start,end);
  // Graduations in world units, capped to keep long warehouse dimensions light.
  const step=length<=1 ? .01 :length<=10 ? .1 :length<=100?1:10;
  for(let i=1;i*step<length&&i<=160;i++){
    const p=start.clone().addScaledVector(direction,i*step);
    push(p,p.clone().addScaledVector(normal,Math.min(step*.6,i%10===0 ? .024 :i%5===0 ? .016 :.008)));
  }
  const h=Math.min(.045,length*.18);
  for(const [base,p,sign] of [[a,start,1],[b,end,-1]]){
    push(base,p.clone().addScaledVector(normal,h*.35));
    const foot=p.clone().addScaledVector(direction,h*sign);
    for(const side of [-1,1])push(p,foot.clone().addScaledVector(normal,side*h*.4));
  }
  return start.lerp(end,.5).addScaledVector(normal,.064);
}
function lineNode(positions,color){
  const g=new THREE.BufferGeometry();
  g.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
  const m=new THREE.LineBasicMaterial({color:new THREE.Color(color).convertSRGBToLinear(),toneMapped:false});
  const line=new THREE.LineSegments(g,m);line.raycast=()=>{};return line;
}
export function buildMeasure(view,node,item){
  const p=item.points.map(vector),fmt=(n,area)=>measurementText(n,item.unit,area);
  function tag(text,center,width=.65){
    const label=view.label(text,width,width*.20,512,undefined,.105);
    label.position.copy(center);label.userData.workshopBillboard=true;
    // Draw after the translucent panel and its trim, retaining solid occlusion.
    label.renderOrder=2;
    label.raycast=()=>{};node.add(label);
  }
  if(item.dimension){
    const along=p.slice(1).map(b=>b.clone().sub(p[0]));
    const [w,h,d]=along;
    const axes=along.filter(axis=>axis.length()>=.0001);
    const extent=Math.max(...item.metrics.dimensions);
    if(axes.length===2){
      // Keep panel dimensions inside the measured face, clear of neighbouring
      // screens and tool trays. Lift the marks slightly to avoid depth flicker.
      const [u,v]=axes,span=Math.min(u.length(),v.length());
      const front=new V().crossVectors(u,v).normalize();
      if(v===d&&u===w)front.negate(); // The upper face of a horizontal plane.
      const corner=p[0].clone().addScaledVector(front,Math.min(.003,span*.01));
      const inset=Math.min(.09,.055*span);
      const size=Math.min(.65,.33*u.length(),.5*v.length());
      for(const delta of axes){
        const i=along.indexOf(delta),second=delta===v;
        const a=second?corner.clone().add(u):corner;
        const normal=(second?u.clone().negate():v.clone()).normalize();
        const positions=[];
        ticks(positions,a,a.clone().add(delta),normal,inset);
        node.add(lineNode(positions,ink[i]));
        const center=a.clone().addScaledVector(delta,.5)
          .addScaledVector(normal,inset*1.5+size*(second ? .5 : .1));
        tag(axisNames[i]+'  '+fmt(item.metrics.dimensions[i]),center,size);
      }
      return;
    }
    // Draw width and depth from the upper corners, above the floor.
    const normals=[h.clone(),w.clone().negate(),w.clone()];
    const top=p[0].clone().add(h);
    const start=[top.clone().add(d),p[0].clone().add(d),top.clone().add(w)];
    const compact=extent<=.45&&axes.length===3;
    const offset=compact ? .025 :Math.max(.055,Math.min(.3,extent*.12));
    along.forEach((delta,i)=>{
      if(delta.length()<.0001)return;
      const a=start[i],positions=[];
      let normal=normals[i];
      if(!normal.lengthSq())normal=new V(0,-1,0);
      const center=ticks(positions,a,a.clone().add(delta),normal.normalize(),offset);
      node.add(lineNode(positions,ink[i]));
      if(compact){
        // A full label between two nearby samples can run into the next part.
        // Keep the extension lines but tuck each reading close to its edge.
        center.addScaledVector(normal,-.038);
        if(i===2)center.addScaledVector(h.clone().normalize(),.065);
        tag(fmt(item.metrics.dimensions[i]),center,.15);
      }else tag(axisNames[i]+'  '+fmt(item.metrics.dimensions[i]),center,Math.min(.78,Math.max(.25,extent*.46)));
    });
  }else if(item.area){
    const center=p.reduce((v,q)=>v.add(q),new V()).multiplyScalar(1/p.length);
    const positions=[];
    p.forEach((v,i)=>positions.push(...v.toArray(),...p[(i+1)%p.length].toArray()));
    node.add(lineNode(positions,item.color));
    tag(fmt(item.metrics.area,true)+'  ·  P '+fmt(item.metrics.length),center.add(new V(0,.09,0)),1.08);
  }else{
    const ctx=view.workshop.ctx;
    const camera=ctx.vrMode&&ctx.renderer?.xr?.getCamera?.(ctx.camera)||ctx.camera;
    const eye=camera.getWorldPosition(new V()).sub(vector(item.position))
      .applyQuaternion(new THREE.Quaternion().fromArray(item.quaternion).normalize().inverse());
    // Draw graduations on the pickable line itself. Lift the graphics off
    // coplanar surfaces without moving the stored endpoints or the snap line.
    const display=p.map(v=>v.clone().addScaledVector(eye.clone().sub(v).normalize(),.003));
    const positions=[];
    for(let i=1;i<p.length;i++){
      const a=display[i-1],b=display[i],dir=p[i].clone().sub(p[i-1]),length=dir.length();
      dir.normalize();
      const normal=new V().crossVectors(eye.clone().sub(a),dir);
      if(normal.lengthSq()<1e-8)normal.set(0,1,0);
      normal.normalize();
      if(normal.y<0)normal.negate();
      const center=ticks(positions,a,b,normal,0);
      // Long chains remain readable by pointing to any segment for its length.
      if(center&&(p.length<=9||i===p.length-1)){
        const width=Math.min(.58,Math.max(.25,length*.45));
        center.addScaledVector(normal,width*(Math.abs(dir.y)>.7 ? .43 : .06));
        tag(fmt(length),center,width);
      }
    }
    node.add(lineNode(positions,item.color));
  }
}

export default class WorkshopMeasure {
  constructor(workshop){
    this.w=workshop;this.path=new MeasurePath(this);
    this.snap=true;this.axis=0;this.unit='m';this.part=false;this.free=false;
    this.ray=new THREE.Raycaster();this.ray.far=60;
    this.targets=[];this.bounds=new THREE.Sphere();
    this.hint='';this.last='';
    if(workshop.dom?.body&&workshop.dom.createElementNS)this.controls();
  }
  get active(){return Object.hasOwn(modes,this.w.mode);}
  get axisName(){return axes[this.axis];}
  get modeName(){return modes[this.w.mode];}
  get activeHint(){
    const w=this.w;
    return w.mode==='dimensions'?(this.part?'Selecciona una pieza':'Selecciona un objeto'):
      w.mode==='area'?'Vértices · '+w.points.length:this.path.next;
  }
  get summary(){
    const s=this.w.mode==='distance'&&this.path.current?.item||this.w.items.slice().reverse().find(i=>i.kind==='measure');
    if(!s)return '';
    if(this.w.mode==='distance'&&this.path.independent)return this.w.points.length?'Marca B para medir desde A':'Elige A para otra medida';
    if(!s.area&&!s.dimension&&s.points.length>2){
      const unit=this.w.mode==='distance'?this.unit:s.unit;
      const segment=this.path.lastSegment(s);
      return segment.label+' '+measurementText(segment.length,unit)+' · '+(s.points.length-1)+' tramos · Total '+measurementText(s.metrics.length,unit);
    }
    if(this.w.mode==='distance'&&this.path.current)return 'A–B '+measurementText(s.metrics.length,this.unit)+' · Toca para continuar';
    return s.dimension?s.metrics.dimensions.filter(n=>n>.0001).map(n=>measurementText(n,s.unit)).join(' × '):
      measurementText(s.area?s.metrics.area:s.metrics.length,s.unit,s.area);
  }
  cycle(key){
    if(key==='unit')this.unit=units[(units.indexOf(this.unit)+1)%3];
    if(key==='axis')this.axis=(this.axis+1)%4;
    if(key==='snap'||key==='free'||key==='part')this[key]=!this[key];
    const c=this.choice;
    if(c?.ray&&!c.from&&(key==='axis'||key==='snap')){
      const hit=this.aim({sketchRay:c.ray});
      if(hit)return this.stage(hit);
      return this.discard();
    }
    this.refresh();
  }
  pointer(ray,event){
    const w=this.w;
    if(!this.active||w.ctx.vrMode||w.inputBlocked||!w.editable)return;
    this.touch=event?.pointerType==='touch';
    this.mouse=ray.clone();
    const controller={sketchRay:this.mouse};
    let sample=event;
    if(w.measurePending||this.path.drag||this.fineDrag||event?.isPrimary===false)return {move(){},end(){}};
    this.path.begin(controller,event);
    return {
      move:(next,e)=>{this.mouse=controller.sketchRay=next.clone();sample=e;},
      end:cancelled=>{
        if(cancelled||w.inputBlocked||!w.editable)this.path.cancel(controller);
        else return this.path.release(controller,sample);
      }
    };
  }
  aim(controller,fine=false){
    const w=this.w;
    const source=w.controllerRay(controller);
    const distance=w.mode==='distance';
    const tip=w.ctx.vrMode&&w.mode!=='dimensions'&&
      (this.free?w.xrTools?.tip(controller):controller?.getTouchHit?.()?.point);
    let hit;
    if(w.ctx.vrMode&&this.free&&w.mode!=='dimensions'&&!tip)return;
    if(tip)hit={point:tip,tip:true};
    else{
      if(!source)return;
      this.ray.ray.copy(source);
      const ctx=w.ctx,targets=this.targets;
      targets.length=0;
      const visit=o=>{
        if(!o||o===ctx.cameraRig||o===ctx.camera||o===w.view.pointer||o===w.view.previewLine||!o.visible)return;
        if(o!==w.view.group&&!visible(o))return;
        const id=o.userData.workshopId;
        if(id&&w.view.nodes.get(id)?.item.kind!=='module')return;
        if(physical(o)){
          const g=o.geometry;
          if(!g.boundingSphere&&!o.isInstancedMesh)g.computeBoundingSphere();
          if(o.isInstancedMesh||!g.boundingSphere||this.ray.ray.intersectsSphere(this.bounds.copy(g.boundingSphere).applyMatrix4(o.matrixWorld)))targets.push(o);
        }
        for(const child of o.children)visit(child);
      };
      // A native hall panel can be parented to a non-collidable anchor.
      // Measure the registered screen, never the toolbar, trim or wall behind it.
      for(const entry of w.view.nodes.values()){
        if(!entry.active)continue;
        if(entry.bench){
          const root=entry.bench.root;
          let ancestor=root;
          while(ancestor?.visible)ancestor=ancestor.parent;
          if(!ancestor){
            root.updateWorldMatrix(true,true);
            targets.push(...entry.bench.targets);
          }
        }
        if(entry.bar?.mode!=='open')continue;
        const face=entry.planes?.find(o=>o.userData.workshopBoard||o.userData.workshopBrowserScreen);
        if(!face)continue;
        let parent=face;
        while(parent?.visible)parent=parent.parent;
        if(parent)continue;
        face.updateWorldMatrix(true,false);
        targets.push(face);
      }
      if(ctx.scene)visit(ctx.scene);
      else {visit(w.view.group);visit(w.studio.editor.root);}
      hit=this.ray.intersectObjects(targets,false)[0];
    }
    if(distance&&!fine)hit=this.path.pick(hit,source,tip);
    this.targets.length=0;
    if(!hit)return;
    const snapped=!fine&&!hit.snapped&&!tip&&this.snap&&w.mode!=='dimensions'&&snapVertex(hit,Math.min(.038,.009+.004*hit.distance));
    if(snapped){hit.point=snapped;hit.snapped=true;}
    if(distance&&this.axis&&!hit.row&&!hit.draft){
      const moving=this.path.drag&&this.path.moving||fine&&(this.choice?.from||this.path.handle(this.choice?.hit));
      const a=moving?null:this.path.origin;
      if(a)for(let i=0;i<3;i++)if(i!==this.axis-1)hit.point.setComponent(i,a[i]);
    }
    return hit;
  }
  press(controller){
    const w=this.w;
    if(w.measurePending||!this.active||this.path.drag||this.fineDrag)return;
    if(w.ctx.vrMode&&(controller?.userData?.xrDirectTouch||
       w.xrTools.rows.some(row=>row.controller===controller&&row.active)))return this.path.begin(controller);
    // Keyboard, gamepad and the centre action on touch screens use the same
    // pending placement as a pointer. They never bypass confirmation.
    return this.stage(this.aim(controller));
  }
  get action(){
    const w=this.w;
    if(w.mode==='dimensions')return this.part?'Medir pieza':'Medir objeto';
    if(w.mode==='area')return this.closesArea?'Cerrar área':'Fijar '+(w.points.length+1);
    return this.path.action;
  }
  get closesArea(){
    return this.w.points.length>=3&&this.choice&&schema.sketch.distance(this.choice.hit.point.toArray(),this.w.points[0])<.018;
  }
  stage(hit,from=null,tap=true){
    const w=this.w;
    if(!this.active||!w.editable||w.inputBlocked||w.measurePending)return;
    if(!hit){
      this.discard();w.studio.message('Apunta a una superficie o elige Punta en RV.');return;
    }
    // In XR the second selection must target the same visible position.
    // A different ray or a drag only repositions the preview.
    const old=this.choice;
    if(w.ctx.vrMode&&tap&&old?.vr&&old.hit.point.distanceTo(hit.point)<Math.min(.045,.015+(hit.distance||0)*.008)
      &&(w.mode!=='dimensions'||old.hit.object===hit.object&&old.hit.instanceId===hit.instanceId))return this.confirm();
    this.choice={hit:{...hit,point:hit.point.clone()},from,mode:w.mode,vr:!!w.ctx.vrMode,
      anchor:this.path.current?.item,generation:w.generation,ray:w.ctx.vrMode?null:this.ray.ray.clone()};
    this.last='';
    this.preview();
  }
  discard(){
    this.choice=null;this.fineDrag=null;
    this.path.cancel();
    this.w.sketchPanel?.cursor.snap(null);
    this.refresh();
  }
  confirm(){
    const w=this.w,c=this.choice;
    if(!c||this.path.drag||this.fineDrag||w.measurePending||w.inputBlocked||!w.editable)return;
    if(c.generation!==w.generation||c.mode!==w.mode||c.vr!==!!w.ctx.vrMode)return this.discard();
    const changed=[c.anchor,c.hit.row?.item,c.from?.row?.item].some(item=>item&&this.path.row(item.id)?.item.revision!==item.revision);
    if(changed){
      this.discard();w.studio.message('La medida cambió. Vuelve a apuntar.');return;
    }
    const {hit,from}=c,close=this.closesArea;
    this.placedTip=this.touch?hit.point:null;
    this.choice=null;this.last='';this.hint='';
    w.sketchPanel?.cursor.snap(null);
    if(w.mode==='distance')return this.path.apply(hit,from);
    if(w.mode==='dimensions'){
      try{w.points=dimensionPoints(hit,w.studio.editor.root,this.part);}
      catch(e){this.refresh();w.studio.message(e.message);return;}
      return w.finishMeasure();
    }
    if(close)return w.finishMeasure();
    const point=hit.point.toArray(),a=w.points.at(-1);
    if(!a||schema.sketch.distance(point,a)>=.0005)w.points.push(point);
    if(w.points.length===64)return w.finishMeasure();
    this.refresh();
  }
  async undo(){
    const w=this.w,generation=w.generation;
    if(this.choice||this.path.drag)return this.discard();
    this.placedTip=null;
    if(w.measurePending)await w.queue.catch(()=>{});
    if(generation!==w.generation||w.measurePending)return;
    if(w.mode==='distance'&&await this.path.undo())return;
    if(!w.measurePending&&w.points.length){w.points.pop();this.refresh();return;}
    await w.queue.catch(()=>{});
    if(generation!==w.generation)return;
    const id=w.studio.client.user?.id||'local';
    const last=w.items.slice().reverse().find(i=>i.kind==='measure'&&i.ownerId===id);
    if(last){
      if(w.mode==='distance'&&!last.dimension&&!last.area&&last.points.length>2){
        const row=this.path.row(last.id);
        return this.path.save(row.points.slice(0,-1).map(v=>v.toArray()),row,'undo');
      }
      await w.send('delete',{id:last.id});
    }
    this.refresh();
  }
  refresh(){
    this.last='';this.hint='';
    this.w.view?.preview([]);
    if(this.path.pins||this.w.mode==='distance')this.path.drawPins(this.choice?.hit);
    this.w.changed();
    this.sync();
  }
  preview(controller){
    const w=this.w;
    const choice=!this.path.drag&&this.choice;
    const idleTouch=this.touch&&!w.ctx.vrMode&&!this.path.drag;
    const hit=choice?choice.hit:idleTouch?null:this.aim(controller);
    const p=hit?.point;
    const constrained=w.mode==='distance'&&this.axis&&this.path.origin;
    if(!w.ctx.vrMode){
      const follow=choice?this.touch||this.fineDrag:hit?.snapped||constrained;
      w.sketchPanel?.cursor.snap(follow?p:idleTouch?this.placedTip:null);
    }
    if(w.mode!=='distance')this.path.drawPins(hit);
    let hint=this.activeHint;
    if(w.mode==='distance')hint=this.path.preview(hit,n=>measurementText(n,this.unit));
    else if(p&&w.points.length&&w.mode==='area'){
      const points=w.points.concat([p.toArray()]);
      const area=w.mode==='area'&&points.length>=3;
      try{
        const metrics=schema.metrics(points,area);
        hint=area?measurementText(metrics.area,this.unit,true)+' · P '+measurementText(metrics.length,this.unit):measurementText(metrics.length,this.unit);
      }catch(_){hint='Revisa el plano del contorno';}
      if(area)points.push(points[0]);
      w.view.preview(points,'#e09b26',true);
    }else w.view.preview(w.points.length&&!w.measurePending?w.points:[],'#e09b26',true);
    if(w.mode!=='distance'&&hit?.snapped)hint+=' · Vértice';
    if(choice&&w.ctx.vrMode)hint=this.action+' · vuelve a pulsar aquí';
    this.hint=hint;
    this.sync();
    if(w.ctx.vrMode&&p)this.showCaption(hint,p);
    else if(this.caption)this.caption.visible=false;
    return choice&&w.ctx.vrMode&&controller?this.aim(controller)?.point:p;
  }
  showCaption(text,point){
    const w=this.w;
    if(!this.caption){
      this.caption=w.view.label('',.56,.082,512);this.caption.renderOrder=3;
      this.caption.material.map.generateMipmaps=false;this.caption.material.map.minFilter=THREE.LinearFilter;
      this.caption.raycast=()=>{};this.caption.userData.editorRuntimeHelper=true;
      w.view.group.add(this.caption);
    }
    const tag=this.caption;
    tag.visible=true;
    const eye=w.ctx.renderer?.xr?.getCamera?.(w.ctx.camera)||w.ctx.camera;
    tag.quaternion.copy(eye.getWorldQuaternion(new THREE.Quaternion()));
    const distance=point.distanceTo(eye.getWorldPosition(new V()));
    const scale=THREE.Math.clamp(distance*.42,.21,4);
    tag.position.copy(point).add(new V(0,.10*scale,0).applyQuaternion(tag.quaternion));
    tag.scale.setScalar(scale);
    if(tag.name===text)return;
    tag.name=text;
    const map=tag.material.map,c=map.image,d=c.getContext('2d');
    d.clearRect?.(0,0,512,c.workshopLogicalHeight);
    d.fillStyle='#112f38';d.fillRect(0,0,512,c.workshopLogicalHeight);
    d.fillStyle='#b8ffe9';d.font='bold 35px Arial';
    d.fillText(text,256,c.workshopLogicalHeight/2,487);map.needsUpdate=true;
  }
  // Express small corrections in screen pixels. Reproject against the
  // actual mesh, without re-snapping to the vertex we are leaving.
  adjust(base,dx,dy){
    const w=this.w,canvas=w.ctx.renderer?.domElement;
    if(!canvas||!base||!this.choice||this.path.drag||w.measurePending||w.inputBlocked||!w.editable)return;
    const {width,height}=canvas.getBoundingClientRect();
    if(!width||!height)return;
    const camera=w.ctx.camera;
    camera.updateWorldMatrix(true,false);
    const ndc=base.hit.point.clone().project(camera);
    ndc.x+=dx*2/width;ndc.y-=dy*2/height;
    if(Math.abs(ndc.x)>1||Math.abs(ndc.y)>1||Math.abs(ndc.z)>1)return;
    this.ray.setFromCamera(ndc,camera);
    const hit=this.aim({sketchRay:this.ray.ray},true);
    if(!hit||base.hit.object&&hit.object!==base.hit.object)return;
    const from=base.from||(this.path.handle(base.hit)?base.hit:null);
    this.choice={...base,hit,from,ray:this.ray.ray.clone()};
    this.preview();
  }
  bindPrecision(){
    const w=this.w,win=w.dom.defaultView,pad=this.buttons.fine;
    const finish=(e,cancel)=>{
      const g=this.fineDrag;
      if(!g||g.id!==e.pointerId)return;
      if(g.frame)win.cancelAnimationFrame(g.frame);
      if(cancel){this.choice=g.base;this.preview();}
      else if(g.moved)this.adjust(g.base,(e.clientX-g.x)/5,(e.clientY-g.y)/5);
      this.fineDrag=null;
      if(pad.hasPointerCapture?.(g.id))pad.releasePointerCapture(g.id);
    };
    pad.addEventListener('pointerdown',e=>{
      if(!this.choice||this.fineDrag||this.path.drag||e.button!==0||e.isPrimary===false)return;
      e.preventDefault();pad.setPointerCapture(e.pointerId);
      this.fineDrag={base:this.choice,x:e.clientX,y:e.clientY,id:e.pointerId};
    });
    pad.addEventListener('pointermove',e=>{
      const g=this.fineDrag;
      if(!g||g.id!==e.pointerId)return;
      g.dx=(e.clientX-g.x)/5;g.dy=(e.clientY-g.y)/5;
      g.moved=true;
      if(!g.frame)g.frame=win.requestAnimationFrame(()=>{
        g.frame=0;
        if(g===this.fineDrag)this.adjust(g.base,g.dx,g.dy);
      });
    });
    for(const type of ['pointerup','pointercancel','lostpointercapture'])pad.addEventListener(type,e=>finish(e,type!=='pointerup'));
    const arrows={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]};
    const key=e=>{
      if(!this.choice||this.root.hidden||this.fineDrag||this.path.drag||e.ctrlKey||e.altKey||e.metaKey||
        e.target?.isContentEditable||e.target?.closest?.('input,textarea,select,a,[role="dialog"]'))return;
      if(e.key==='Enter'&&e.target?.closest?.('button')&&e.target!==pad)return;
      if(e.key!=='Escape'&&e.key!=='Enter'&&!Object.hasOwn(arrows,e.key))return;
      e.preventDefault();e.stopImmediatePropagation();
      if(e.key==='Escape')this.discard();
      else if(e.key==='Enter'){if(!e.repeat)this.buttons.confirm.click();}
      else{
        const [x,y]=arrows[e.key],step=e.shiftKey ? .25 : 1;
        this.adjust(this.choice,x*step,y*step);
      }
    };
    const blur=()=>{if(this.choice||this.path.drag)this.discard();};
    win.addEventListener('keydown',key,true);
    win.addEventListener('blur',blur);
    this.unbindPrecision=()=>{win.removeEventListener('keydown',key,true);win.removeEventListener('blur',blur);};
  }
  controls(){
    const w=this.w,doc=w.dom;
    const add=(tag,cls)=>{
      const e=doc.createElement(tag);e.className=cls;return e;
    };
    const root=this.root=add('aside','st-meter');
    root.hidden=true;root.setAttribute('aria-label','Metro y cotas');
    const bar=add('div','meter-bar');
    root.appendChild(bar);doc.body.appendChild(root);
    const buttons=this.buttons={};
    const button=(row,key,title,fn)=>{
      const e=add('button','');e.type='button';e.textContent=title;
      row.appendChild(e);buttons[key]=e;
      const run=()=>Promise.resolve().then(fn).catch(err=>w.studio.message(err.message));
      // A browser may suppress a synthetic click after a drag. Touch and
      // stylus activate on a release inside the button, once per gesture.
      let contact,handled=false;
      e.onpointerdown=event=>{
        handled=event.pointerType==='touch'||event.pointerType==='pen';
        if(!handled||event.button!==0||event.isPrimary===false||e.disabled)return;
        contact={id:event.pointerId,x:event.clientX,y:event.clientY};
      };
      e.onpointercancel=e.onlostpointercapture=()=>{contact=null;};
      e.onpointerup=event=>{
        if(!contact||contact.id!==event.pointerId)return;
        const {x,y}=contact,box=e.getBoundingClientRect();
        contact=null;
        if(!e.disabled&&event.clientX>=box.left&&event.clientX<=box.right&&event.clientY>=box.top&&event.clientY<=box.bottom&&
          Math.hypot(event.clientX-x,event.clientY-y)<14)run();
      };
      e.onclick=event=>{if(!handled||event.detail===0)run();};
    };
    const title=add('strong','');title.textContent='Metro';bar.appendChild(title);
    this.readout=add('output','');bar.appendChild(this.readout);
    const compact=mini=>{
      root.classList.toggle('meter-compact',mini);
      buttons.options.textContent=mini?'Opciones':'Ocultar';
      buttons.options.setAttribute('aria-expanded',String(!mini));
    };
    button(bar,'options','Opciones',()=>compact(!root.classList.contains('meter-compact')));
    buttons.options.className='meter-toggle';
    this.touch=!!doc.defaultView.matchMedia?.('(pointer: coarse)').matches;
    compact(this.touch||!!doc.defaultView.matchMedia?.('(max-height: 540px)').matches);
    button(bar,'close','×',()=>w.setMode('select'));buttons.close.setAttribute('aria-label','Cerrar metro');
    const modesRow=add('div','meter-options'),settings=add('div','meter-options');
    root.appendChild(modesRow);root.appendChild(settings);
    for(const [id,title] of Object.entries(modes))button(modesRow,id,title,()=>w.setMode(id));
    for(const key of ['unit','axis','snap','part'])button(settings,key,'',()=>this.cycle(key));
    button(settings,'finish','Cerrar área',()=>w.finishMeasure());
    button(settings,'new','Nueva',()=>this.path.restart());
    buttons.new.className='meter-new';buttons.new.title='Terminar el recorrido e iniciar otro';
    button(settings,'undo','Deshacer',()=>this.undo());
    this.result=add('div','meter-result');root.appendChild(this.result);
    const placement=add('div','meter-placement');root.appendChild(placement);
    button(placement,'fine','Ajuste fino',()=>{});
    buttons.fine.className='meter-fine';buttons.fine.title='Desliza para ajustar o usa las flechas del teclado';
    button(placement,'confirm','Fijar A',()=>this.confirm());
    buttons.confirm.className='meter-confirm';buttons.confirm.title='Confirmar la posición (Intro)';
    button(placement,'cancel','Cancelar',()=>this.discard());
    buttons.cancel.className='meter-cancel';buttons.cancel.title='Descartar la vista previa (Esc)';
    this.bindPrecision();
    for(const type of ['pointerdown','pointerup','touchstart','touchend','keydown','keyup','wheel','click'])root.addEventListener(type,e=>e.stopPropagation());
  }
  sync(){
    const w=this.w,show=this.active&&!w.inputBlocked&&!w.ctx.vrMode&&w.editable;
    if(this.root&&this.root.hidden===show)this.root.hidden=!show;
    if(this.choice&&(!this.active||w.inputBlocked||this.choice.vr!==!!w.ctx.vrMode)){this.choice=null;this.fineDrag=null;this.hint='';w.view?.preview([]);}
    if(this.path.pins&&(!this.active||w.inputBlocked))this.path.pins.visible=false;
    if(!this.active||w.inputBlocked||!w.ctx.vrMode){
      if(this.caption)this.caption.visible=false;
    }
    if(!show||!this.root)return;
    const hint=this.hint||this.activeHint;
    const key=[w.mode,hint,!!this.choice,this.action,!!this.path.drag,!!w.measurePending,this.axis,this.unit,this.snap,this.part,w.points.length,w.revision].join('|');
    if(this.last===key)return;
    this.last=key;
    const buttons=this.buttons;
    for(const mode of Object.keys(modes))buttons[mode].setAttribute('aria-pressed',String(w.mode===mode));
    buttons.unit.textContent=this.unit;
    buttons.axis.hidden=w.mode!=='distance';buttons.axis.textContent='Eje '+this.axisName;
    buttons.snap.hidden=w.mode==='dimensions';buttons.snap.textContent=this.snap?'Imán ✓':'Imán';
    buttons.snap.setAttribute('aria-pressed',String(this.snap));
    buttons.part.hidden=w.mode!=='dimensions';buttons.part.textContent=this.part?'Pieza':'Conjunto';
    buttons.finish.hidden=w.mode!=='area';buttons.finish.disabled=w.points.length<3||!!this.choice;
    const ready=this.choice&&!w.measurePending&&!this.path.drag;
    buttons.confirm.disabled=!ready||!!this.choice?.hit.draft;
    buttons.confirm.textContent=this.action;
    buttons.fine.disabled=buttons.cancel.disabled=!ready;
    buttons.fine.hidden=w.mode==='dimensions';
    buttons.undo.disabled=!!w.measurePending;
    buttons.new.hidden=w.mode!=='distance';buttons.new.disabled=!!w.measurePending;
    this.readout.textContent=hint;
    const guide=w.mode==='dimensions'?'Selecciona un objeto y confirma.':
      this.choice?(this.touch?'Desliza sobre Ajuste fino para mover la punta.':'Flechas para ajustar · Intro para confirmar'):
      'Apunta y pulsa «'+this.action+'».';
    this.result.textContent=this.summary||guide;
  }
  clear(){
    this.path.clear();this.mouse=null;this.last='';this.hint='';
    if(this.caption){this.w.view.disposeNode(this.caption);this.caption=null;}
    if(this.root)this.root.hidden=true;
  }
  dispose(){this.unbindPrecision?.();this.clear();this.root?.remove();}
}
