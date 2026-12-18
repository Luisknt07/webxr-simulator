import * as THREE from 'three';
import schema from '../shared/workshop.cjs';

const V=THREE.Vector3;
const distance=schema.sketch.distance;
const name=i=>i<26?String.fromCharCode(65+i):String(i+1);
const vec=p=>new V().fromArray(p);
const fresh=(row,id,revision)=>!!row&&row.item.id===id&&row.item.revision===revision;

// Measurements can have been moved in the editor. Pick their world points
// and convert back to the same model space only when committing the edit.
function pathRow(item,owner){
  const q=new THREE.Quaternion().fromArray(item.quaternion).normalize(),offset=vec(item.position);
  const points=item.points.map(p=>vec(p).applyQuaternion(q).add(offset));
  const inverse=q.clone().inverse();
  return {item,points,mine:item.ownerId===owner,
    local:p=>vec(p).sub(offset).applyQuaternion(inverse).toArray()};
}

export default class MeasurePath {
  constructor(meter){
    this.m=meter;this.w=meter.w;
    this.history=[];
  }
  get rows(){
    const w=this.w;
    if(this.items!==w.items){
      this.items=w.items;
      const owner=w.studio.client.user?.id||'local';
      this.paths=w.items.filter(i=>i.kind==='measure'&&!i.area&&!i.dimension).map(i=>pathRow(i,owner));
    }
    return this.paths;
  }
  row(id){return id&&this.rows.find(r=>r.item.id===id);}
  get current(){return this.row(this.id);}
  get origin(){
    if(this.w.points.length)return this.w.points[0];
    const points=this.current?.points;
    return points?.[this.reverse?0:points.length-1].toArray();
  }
  lastSegment(item){
    const p=item.points,i=this.reverse&&item.id===this.id?1:p.length-1;
    return {label:name(i-1)+'–'+name(i),length:distance(p[i-1],p[i])};
  }
  get next(){
    const n=this.current?.points.length||this.w.points.length;
    return n?name(this.reverse?0:n-1)+' → '+name(n):'Elige el punto A';
  }
  reset(independent=false){
    this.m.choice=null;this.m.fineDrag=null;this.m.placedTip=null;
    this.independent=independent;
    if(!independent)this.history=[];
    this.cancel();this.id=null;this.reverse=false;this.epoch=(this.epoch||0)+1;
    if(this.pins)this.pins.visible=false;
  }
  restart(){
    if(this.w.measurePending)return;
    this.reset(true);this.w.points=[];this.w.sketchPanel?.cursor.snap(null);this.m.refresh();
  }
  get pixelScale(){
    const {camera,renderer}=this.w.ctx;
    return 2*Math.tan((camera.fov||65)*Math.PI/360)/(camera.zoom||1)/(renderer?.domElement?.clientHeight||900);
  }
  // Compare with the pointing ray rather than the object behind a silhouette.
  // This also lets the hook pick a point in empty space in immersive mode.
  pick(hit,source,tip){
    const m=this.m,w=this.w,drag=this.drag&&this.moving;
    const ray=source?m.ray.ray:null;
    if((!tip&&!ray)||(drag&&!m.snap))return hit;
    const px=this.pixelScale;
    const probe=new V(),near=new V();
    let best,score=Infinity;
    const consider=(v,weight,info)=>{
      const depth=tip?0:probe.copy(v).sub(ray.origin).dot(ray.direction);
      if(!tip&&(depth<=0||depth>m.ray.far||hit&&depth>hit.distance+.04))return;
      let limit=tip ? .022 :Math.min(.06,Math.max(.009,depth*px*(m.touch?18:11)));
      if(!m.snap)limit*=.35;
      if(info.index!==undefined){
        // Leave room to pick the middle even between two close handles.
        const {points}=info.row,i=info.index;
        if(i)limit=Math.min(limit,.34*v.distanceTo(points[i-1]));
        if(i+1<points.length)limit=Math.min(limit,.34*v.distanceTo(points[i+1]));
        limit=Math.max(.0002,limit);
      }
      const d=tip?v.distanceTo(tip):Math.sqrt(ray.distanceSqToPoint(v));
      const s=d/limit+weight;
      if(d>limit||s>=score)return;
      best={...info,point:v.clone(),snapped:true,distance:depth};score=s;
    };
    if(w.points.length&&!drag)consider(vec(w.points[0]),0,{draft:true});
    for(const row of this.rows){
      for(const [index,p] of row.points.entries()){
        if(drag?.row?.item.id===row.item.id&&drag.index===index)continue;
        if(!row.mine&&!m.snap)continue;
        consider(p,0,{row,index});
      }
      if(!m.snap||drag||m.axis)continue;
      for(let i=1;i<row.points.length;i++){
        const a=row.points[i-1],b=row.points[i];
        if(tip)new THREE.Line3(a,b).closestPointToPoint(tip,true,near);
        else ray.distanceSqToSegment(a,b,undefined,near);
        consider(near,1,{row,segment:i});
      }
    }
    if(best)return best;
    if(!m.snap||tip)return hit;
    // Calibrated ruler and box corners remain targetable just outside the
    // visible face. Never snap through an occluding workpiece.
    for(const entry of w.view.nodes.values()){
      const bench=entry.bench;
      if(!bench||!m.targets.includes(bench.targets[0]))continue;
      if(hit?.object===bench.targets[0]){
        const local=bench.root.worldToLocal(hit.point.clone());
        if(Math.abs(local.z-.264)<.028&&Math.abs(local.x)<=.515){
          local.set(Math.max(-50,Math.min(50,Math.round(local.x*100)))/100,.9,.264);
          return {...hit,point:bench.root.localToWorld(local),snapped:true,ruler:true};
        }
      }
      for(const mesh of bench.targets)if(mesh.userData.workshopSample){
        for(const x of [-.5,.5])for(const y of [-.5,.5])for(const z of [-.5,.5]){
          consider(near.set(x,y,z).applyMatrix4(mesh.matrixWorld),0,{corner:true});
        }
      }
    }
    return best||hit;
  }
  // A single draw call for all handles. The small depth bias is visual only,
  // so the reported length and snapping always use the original coordinates.
  drawPins(hit){
    const {w}=this,view=w.view;
    if(!view)return;
    if(!this.pins){
      if(!this.rows.length&&!w.points.length&&!hit&&!this.drag)return;
      const canvas=view.canvas(64,64),d=canvas.getContext('2d');
      for(const [radius,color] of [[31,'#082333'],[26,'#fff'],[14,'#082333'],[7,'#fff']]){
        d.fillStyle=color;d.beginPath();d.arc(32,32,radius,0,2*Math.PI);d.fill();
      }
      const g=new THREE.BufferGeometry();
      for(const key of ['position','color']){
        const data=new Float32Array(3*(schema.KIND_LIMITS.measure*64+4));
        g.setAttribute(key,new THREE.BufferAttribute(data,3).setUsage(THREE.DynamicDrawUsage));
      }
      const material=new THREE.PointsMaterial({map:view.texture(canvas),vertexColors:THREE.VertexColors,
        sizeAttenuation:false,depthWrite:false,transparent:true,alphaTest:.1,toneMapped:false});
      const pins=this.pins=new THREE.Points(g,material);
      pins.userData.editorRuntimeHelper=true;pins.renderOrder=990;
      pins.raycast=()=>{};pins.frustumCulled=false;view.group.add(pins);
    }
    const {geometry,material}=this.pins,{position,color}=geometry.attributes;
    const camera=w.ctx.vrMode&&w.ctx.renderer?.xr?.getCamera?.(w.ctx.camera)||w.ctx.camera;
    const eye=camera.getWorldPosition(new V()),offset=new V();
    material.size=this.m.touch?22:17;
    const scale=w.ctx.vrMode?0:this.pixelScale*material.size*1.25;
    let n=0;
    const pin=(p,active=false,hover=false)=>{
      offset.copy(eye).sub(p);
      // A screen-sized disc would be cut in half by a sloping tabletop.
      const lift=Math.min(.038,scale*offset.length())+(hover ? .004 : .002);
      offset.normalize().multiplyScalar(lift).add(p);
      position.setXYZ(n,offset.x,offset.y,offset.z);
      if(hover)color.setXYZ(n,1,.55,.04);
      else if(active)color.setXYZ(n,.07,1,.59);
      else color.setXYZ(n,.15,.57,1);
      n++;
    };
    const from=this.moving;
    if(w.mode==='distance')for(const row of this.rows){
      const active=this.id===row.item.id?(this.reverse?0:row.points.length-1):-1;
      row.points.forEach((p,i)=>{
        const moving=!this.independent&&row.mine&&from?.row===row&&from.index===i&&hit;
        if(moving||hit?.row===row&&hit.index===i)return;
        pin(p,i===active);
      });
    }
    if(w.mode==='area')w.points.forEach(p=>pin(vec(p),true));
    else if(w.mode==='distance'&&w.points.length&&!hit?.draft&&!(from?.draft&&hit))pin(vec(w.points[0]),true);
    if(hit)pin(hit.point,false,true);
    geometry.setDrawRange(0,n);position.needsUpdate=color.needsUpdate=true;
    this.pins.visible=n>0;
  }
  preview(hit,fmt){
    const w=this.w,p=hit?.point,from=this.moving;
    this.drawPins(hit);
    let hint=this.next,line=[];
    if(p&&from?.row?.mine&&from.index!==undefined&&!this.independent){
      const {index,row}=from,points=row.points.slice();
      points[index]=p;
      line=points.slice(Math.max(0,index-1),index+2);
      const total=points.reduce((sum,v,i)=>i?sum+v.distanceTo(points[i-1]):0,0);
      hint='Mover '+name(index)+' · Total '+fmt(total);
    }else if(p&&from?.draft)hint='Mover A';
    else if(hit?.draft)hint='Arrastra A para ajustar';
    else if(hit?.row?.mine&&!this.independent&&!w.points.length&&(!this.current||hit.row.item.id===this.id)&&!from){
      if(hit.index!==undefined)hint='Punto '+name(hit.index)+' · arrastra o continúa';
      else{
        const i=hit.segment,pts=hit.row.points;
        hint=fmt(pts[i].distanceTo(pts[i-1]))+' · dividir aquí';
      }
    }else if(p){
      const start=this.origin;
      if(start){
        const a=vec(start);
        hint=this.next+' · '+fmt(a.distanceTo(p));
        line=[a,p];
      }
      if(hit.ruler)hint+=' · Regla';
      else if(hit.snapped)hint+=hit.row?' · Punto':' · Vértice';
    }
    if(line.length){
      const camera=w.ctx.vrMode&&w.ctx.renderer?.xr?.getCamera?.(w.ctx.camera)||w.ctx.camera;
      const eye=camera.getWorldPosition(new V());
      line=line.map(v=>v.clone().addScaledVector(eye.clone().sub(v).normalize(),.005).toArray());
    }
    w.view.preview(line,'#e09b26',true);
    return hint;
  }
  begin(controller,event){
    if(this.drag||this.w.measurePending||this.m.fineDrag)return;
    const from=this.m.aim(controller);
    const tip=this.w.ctx.vrMode&&this.w.mode!=='dimensions'&&this.m.free&&this.w.xrTools.tip(controller);
    const ray=Number.isFinite(from?.distance)&&!tip&&!event&&this.m.ray.ray.clone();
    this.drag={controller,from,tip,ray,x:event?.clientX,y:event?.clientY,time:performance.now()};
  }
  moved(hit,e){
    const g=this.drag;
    if(!g?.from)return false;
    // A deliberate hold lets the user make fine adjustments within tap slop.
    const held=performance.now()-g.time>260;
    if(g.x!==undefined&&e?.clientX!==undefined)return Math.hypot(e.clientX-g.x,e.clientY-g.y)>(held?1:this.m.touch?6:3);
    // Compare hand movement independently of depth. A tap on a point
    // suspended in front of a wall must not send it back onto the wall.
    if(g.tip){
      const now=this.w.xrTools.tip(g.controller);
      return now&&g.tip.distanceTo(now)>.003;
    }
    if(g.ray){
      const depth=g.from.distance;
      return g.ray.at(depth,new V()).distanceTo(this.m.ray.ray.at(depth,new V()))>(held ? .003 : .012);
    }
    return hit&&g.from.point.distanceTo(hit.point)>.003;
  }
  cancel(c){
    if(!this.drag||c&&this.drag.controller!==c)return;
    this.drag=null;
    this.w.view?.preview([]);this.w.sketchPanel?.cursor.snap(null);
    this.m.hint='';
    if(this.pins)this.drawPins(this.m.choice?.hit);
  }
  release(controller,e){
    const g=this.drag;
    if(!g||controller!==g.controller)return;
    const {w,m}=this,xr=w.xrTools;
    if(w.ctx.vrMode&&(!xr.available(controller)||m.free&&w.mode!=='dimensions'&&!xr.place()))return this.cancel();
    const hit=m.aim(controller),moved=this.moved(hit,e);
    this.cancel();
    // Position a single candidate, even when the gesture crosses the scene.
    // Only a deliberate drag of a saved handle proposes a correction.
    const from=moved&&this.handle(g.from)?g.from:null;
    const keepTarget=!moved&&(this.handle(g.from)||g.from?.segment!==undefined);
    return m.stage(keepTarget?g.from:hit,from,!moved);
  }
  handle(hit){
    return hit?.draft||hit?.row?.mine&&hit.index!==undefined&&!this.independent;
  }
  get moving(){
    const from=this.drag?this.drag.from:this.m.choice?.from;
    return this.handle(from)?from:null;
  }
  get action(){
    const {hit,from}=this.m.choice||{};
    if(from)return 'Mover '+name(from.index??0);
    if(hit?.draft)return 'A ya fijado';
    if(hit?.row?.mine&&!this.independent&&!this.w.points.length&&(!this.current||hit.row.item.id===this.id)){
      return hit.segment!==undefined?'Dividir':'Seguir desde '+name(hit.index);
    }
    return 'Fijar '+name(this.current?.points.length||this.w.points.length);
  }
  apply(hit,from){
    if(!from)return this.tap(hit);
    const p=hit.point.toArray();
    if(from.draft){this.w.points=[p];this.m.refresh();return;}
    const points=from.row.points.map(v=>v.toArray());points[from.index]=p;
    return this.save(points,from.row,'move');
  }
  tap(hit){
    const w=this.w,point=hit.point.toArray(),{row,index,segment}=hit;
    if(hit.draft){this.m.refresh();return;}
    if(row?.mine&&!this.independent&&!w.points.length&&(!this.current||row.item.id===this.id)){
      if(segment!==undefined){
        const points=row.points.map(v=>v.toArray());points.splice(segment,0,point);
        return this.save(points,row,'split',point);
      }
      if(index===0||index===row.points.length-1){
        this.id=row.item.id;this.reverse=index===0;this.m.unit=row.item.unit||'m';
        this.m.refresh();return;
      }
      // A branch from an interior point leaves the original path intact.
      this.id=null;this.reverse=false;
    }
    return this.add(point);
  }
  add(point){
    const start=this.origin;
    if(!start){this.w.points=[point];this.m.refresh();return;}
    if(distance(start,point)<.0005){this.m.refresh();return;}
    const row=this.current;
    if(!row)return this.save([start,point]);
    const points=row.points.map(v=>v.toArray());
    if(this.reverse)points.unshift(point);else points.push(point);
    return this.save(points,row);
  }
  async save(points,row,action='add',branch){
    const w=this.w;
    if(w.measurePending||w.mode!=='distance'||!w.editable)return;
    if(points.some((p,i)=>i&&distance(p,points[i-1])<.0005)){
      w.studio.message('Separa los extremos del tramo.');return;
    }
    if(points.length>64){w.studio.message('Pulsa Nueva para iniciar otro recorrido.');return;}
    const epoch=this.epoch,request=w.measurePending={};
    try{
      let id;
      if(row){
        const {item}=row;
        if(!row.mine||!fresh(this.row(item.id),item.id,item.revision))throw Error('La medida cambió. Selecciona de nuevo el punto.');
        await w.send('edit-measure',{id:item.id,expectedRevision:item.revision,unit:this.m.unit,points:points.map(row.local)});
        id=item.id;
      }else{
        const result=await w.create('measure',{points,unit:this.m.unit,position:[0,0,0],quaternion:[0,0,0,1]});
        id=result.id;
      }
      if(epoch!==this.epoch)return;
      const saved=this.row(id);
      if(!saved)return;
      if(action!=='undo'){
        this.history.push({id,revision:saved.item.revision,previous:row?.item,branch,
          active:this.id,reverse:this.reverse,independent:this.independent});
        if(this.history.length>64)this.history.shift();
      }
      if(action==='undo')return saved;
      if(action!=='move'){
        this.independent=false;
        w.points=branch?[branch]:[];
        this.id=branch?null:id;
        if(branch||!row)this.reverse=false;
      }
      w.selectedId=id;
    }catch(error){
      if(epoch===this.epoch)w.studio.message(error.message);
    }finally{
      if(w.measurePending===request)w.measurePending=null;
      if(epoch===this.epoch)this.m.refresh();
    }
  }
  async undo(){
    const w=this.w;
    if(this.drag){this.cancel();this.m.refresh();return true;}
    const last=this.history.at(-1),row=this.row(last?.id);
    if(!last||w.points.length&&w.points[0]!==last.branch)return false;
    if(!fresh(row,last.id,last.revision)){
      this.history=[];
      w.studio.message('La medida cambió. Comprueba sus puntos antes de continuar.');
      return true;
    }
    const epoch=this.epoch;
    if(!last.previous){
      const request=w.measurePending={};
      try{await w.send('delete',{id:last.id,expectedRevision:last.revision});}
      finally{if(w.measurePending===request)w.measurePending=null;}
    }else{
      const prev=last.previous,unit=this.m.unit;
      this.m.unit=prev.unit||'m';
      const saved=await this.save(pathRow(prev,prev.ownerId).points.map(v=>v.toArray()),row,'undo');
      if(!saved){if(epoch===this.epoch)this.m.unit=unit;return true;}
    }
    if(epoch!==this.epoch)return true;
    this.history.pop();
    const prior=this.history.slice().reverse().find(entry=>entry.id===last.id);
    if(prior)prior.revision=this.row(last.id)?.item.revision;
    this.id=last.active;this.reverse=last.reverse;this.independent=last.independent;
    w.points=[];
    this.m.refresh();
    return true;
  }
  clear(){
    this.reset();this.items=null;this.paths=[];
    if(this.pins){this.w.view.disposeNode(this.pins);this.pins=null;}
  }
}
