const __layout = require("../../tooling/layout.cjs");
'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),{createRequire}=require('node:module');
const source=fs.readFileSync(__layout.map(path.join(__layout.oldDir("scripts/test-floor-plan-editor.js"),'test-editor-runtime.js')),'utf8'),file=__layout.map(path.join(__layout.oldDir("scripts/test-floor-plan-editor.js"),'test-editor-runtime.js'));
const {harness,THREE}=new Function('require','__dirname',source.slice(0,source.indexOf('async function run()'))+'\nreturn {harness,THREE};')(createRequire(file),__dirname);
const floorSchema=require('../../modules/logistica-industrial/functions/presentacion/schema/industrialFloor'),{validateDocument}=require('../../apps/api/server/validation');
const {drawFloorPlanMap,strokeCoordinates}=require('../../packages/tools/editor/src/FloorPlanMap.js');
const {TYPES}=require('../../packages/tools/editor/src/FloorMarkings.js');
const {guidePoint, snapTargets, markAngle, withMarkAngle, joinAtEnd, closeTrace, connectTrace, openEnds, traceSegments,
  cornerAngle, squareCorner, moveSquareCorner, resizeTraceSegment, equalizeRectangle, isRectangularTrace}=require('../../packages/tools/editor/src/FloorSignagePrecision.js');
const {automaticDirection, closingDirection, floorAxis, inferFloorPoint}=require('../../packages/tools/editor/src/FloorSignageInference.js');
const FloorEditor=require('../../packages/tools/editor/src/FloorPlanEditor.js').default;
async function run(){
  const f=harness(),e=f.editor;await e.ready;e.active=true;const api=new FloorEditor(e),base=floorSchema.normalize({type:'industrialFloor',version:1,bounds:[-10,-10,10,10],floorY:0});
  assert(!Object.hasOwn(base,'texts')&&!Object.hasOwn(base,'paintStrokes'),'Legacy descriptors keep their canonical representation.');
  const plan=api.descriptor(base,[{type:'walkways',x:0,z:0,width:1.6,depth:8},{type:'labels',text:'LÍNEA DE ENVASADO',x:0,z:1,width:3,depth:.6,angle:90},{type:'signs',text:'DESPACHO 02',x:4,z:2,kind:1,angle:45,height:1.9,surface:1}]);
  assert.equal(api.rows(plan)[2].height,1.9);assert.equal(api.rows(plan)[2].surface,1);assert.deepEqual(api.descriptor(base,api.rows(plan)).signs,plan.signs,'Editing preserves mounting height and orientation.');
  const overlapping = [
    {type:'walkways',x:0,z:0,width:4,depth:4,angle:0},
    {type:'labels',x:0,z:0,width:1.1,depth:.25,angle:0,text:'BAHÍA'},
    {type:'signs',x:0,z:0,width:1.3,depth:.56,angle:0,text:'ALTO',kind:6}
  ];
  const mapCanvas = {width:800,height:520,getContext:()=>null};
  const enclosed = drawFloorPlanMap(mapCanvas, base.bounds, overlapping, TYPES, overlapping[0]);
  assert.equal(enclosed.pick(...enclosed.project(0,0)),1,'A large selected zone still allows picking a mark within it.');
  const active = drawFloorPlanMap(mapCanvas, base.bounds, overlapping, TYPES, overlapping[2]);
  assert.equal(active.pick(...active.project(0,0)),2,'Dragging a highlighted pictogram picks it above a smaller overlapping text mark.');
  const traffic={...plan,vehicleLanes:[[-5,-5,-2,5]],vehicleArrows:[[-3,0,.7131947]],vehicleStops:[[-5,0,-2,.1]]};
  const editable=api.rows(traffic);
  const edited=api.descriptor(traffic,editable);for(const key of ['vehicleLanes','vehicleArrows','vehicleStops'])assert.deepEqual(edited[key],traffic[key],'Unedited traffic markings retain their coordinates and orientation.');
  editable.find(row=>row.type==='vehicleLanes').z=1;
  editable.splice(editable.findIndex(row=>row.type==='vehicleStops'),1);
  editable.push({type:'vehicleArrows',x:-3,z:3,angle:90});
  const trafficChanges=api.descriptor(traffic,editable);
  assert.deepEqual(trafficChanges.vehicleLanes,[[-5,-4,-2,6]]);
  assert.deepEqual(trafficChanges.vehicleArrows,[[-3,0,.7131947],[-3,3,Math.PI/2]]);
  assert.deepEqual(trafficChanges.vehicleStops,[]);
  const bay = api.rows(api.descriptor(base,[{type:'bays',x:0,z:0,width:4,depth:2,angle:0}]))[0];
  const rotated = api.descriptor(base,[withMarkAngle(bay,90)]);
  assert.deepEqual(rotated.bays,[[-1,-2,1,2,90]]);
  assert.deepEqual(api.descriptor(base,api.rows(rotated)),rotated,'The operational footprint and the cardinal turn survive reopening.');
  assert.throws(()=>floorSchema.normalize({...base,bays:[[-1,-2,1,2,45]]}),/90°/);
  for(let kind=0;kind<floorSchema.SIGN_TYPES.length;kind++){const p=api.descriptor(base,[{type:'signs',text:'SEÑAL PERSONALIZADA',x:0,z:0,angle:0,kind}]);assert.equal(api.rows(p)[0].kind,kind);}
  const created=api.apply(plan,api.scope()),id=created.userData.editorId;assert.equal(plan.texts.length,2);assert.deepEqual(api.rows(plan).filter(r=>r.text).map(r=>r.text),plan.texts);
  const strokes = [
    {style:'solid',color:'#E84A50',width:.12,points:[[-2,-4],[2,-4]]},
    {style:'dashed',color:'#ffffff',width:.1,points:[[-2,-3],[0,-3],[0,-1]]},
    {style:'hazard',color:'#ffcc00',width:.18,points:[[1,0],[3,0],[4,1]]}
  ];
  const painted=floorSchema.normalize({...trafficChanges,paintStrokes:strokes});
  const before=JSON.stringify(plan),scope=api.scope(created),rows=api.rows(painted);
  assert.deepEqual(api.descriptor(base,rows).paintStrokes,painted.paintStrokes);
  const firstLine=rows.find(row=>row.type==='paintStrokes');firstLine.x+=1;firstLine.angle=90;
  rows[1].text='ENSAMBLE FINAL';rows[0].width=2.2;const changed=api.descriptor(base,rows);
  assert(changed.paintStrokes[0].points.every(([x,z],index)=>Math.abs(x-1)<1e-8&&Math.abs(z-(-2-4*index))<1e-8));
  assert.equal(changed.paintStrokes[0].color,'#e84a50');
  assert(floorSchema.paint.paths(strokes[1]).length>1);
  assert.equal(new Set(floorSchema.paint.paths(strokes[2]).map(path=>path.color)).size,2);
  assert.throws(()=>floorSchema.normalize({...base,paintStrokes:[{...strokes[0],color:'red'}]}),/color/);
  assert.throws(()=>floorSchema.normalize({...base,paintStrokes:[{...strokes[0],points:[[0,0],[0,0]]}]}),/longitud/);

  const rounded = {...strokes[0], join:'round', radius:.35, points:[[0,0],[2,0],[2,-2]]};
  const elbow = floorSchema.paint.centerline(rounded);
  assert(elbow.length>3 && !elbow.some(([x,z])=>x===2&&z===0));
  assert(elbow.some(([x,z])=>Math.abs(x-1.65)<1e-8&&z===0));
  assert(elbow.some(([x,z])=>x===2&&Math.abs(z+.35)<1e-8));
  const loop = [[0,0],[2,0],[2,2],[0,2],[0,0]], sides=floorSchema.paint.edges(loop,.18);
  assert.deepEqual(sides[0],sides.at(-1),'The last and first strip share the same miter.');
  const closedArc=floorSchema.paint.centerline({...rounded,points:loop});
  assert.deepEqual(closedArc[0],closedArc.at(-1),'A rounded loop closes its final fillet.');
  assert.throws(()=>floorSchema.normalize({...base,paintStrokes:[{...rounded,radius:0}]}),/empalme/);
  const roundedRows=api.rows(floorSchema.normalize({...base,paintStrokes:[rounded]}));
  assert.deepEqual(api.descriptor(base,roundedRows).paintStrokes[0],{...rounded,color:'#e84a50'});
  const offAxis=api.rows(floorSchema.normalize({...base,paintStrokes:[{...strokes[0],points:[[0,0],[3,2]]}]}))[0];
  const exact=withMarkAngle(offAxis,90), aligned=strokeCoordinates(exact);
  assert.equal(markAngle(exact),90);
  assert.equal(aligned[0][0],aligned[1][0],'Cardinal rotation stores an exact shared coordinate.');
  const targets=snapTargets(roundedRows, base.bounds);
  const first=guidePoint([2.06,-2.04],{start:[0,-2],step:90,bounds:base.bounds,targets});
  assert.deepEqual(first,{point:[2,-2],label:'Extremo'});
  assert.deepEqual(guidePoint([2,.3],{start:[0,0],step:90,bounds:base.bounds}).point,[2,0]);
  assert.deepEqual(guidePoint([1.95,-1],{start:[0,-1],step:90,bounds:base.bounds,targets}),{point:[2,-1],label:'Borde'});
  const two=api.rows(floorSchema.normalize({...base,paintStrokes:[
    {...strokes[0],points:[[0,0],[2,0]]},
    {...strokes[0],points:[[2,.06],[2,2]]}
  ]}));
  assert(!joinAtEnd(two[0],two,1e-6,true),'Automatic welding requires coincident ends.');
  const joined=joinAtEnd(two[0],two,.25);
  assert.equal(joined.other,two[1]);
  const joinedPoints=strokeCoordinates(joined.row);
  assert.deepEqual(joinedPoints,[[0,0],[2,0],[2,2]]);
  const movedCorner=moveSquareCorner(joinedPoints,1,squareCorner(joinedPoints,1),[2.6,.4],base.bounds);
  assert.deepEqual(movedCorner,[[0,.4],[2.6,.4],[2.6,2]]);
  assert.equal(cornerAngle(...movedCorner),90);
  const movedLoop=moveSquareCorner(loop,0,squareCorner(loop,0),[-.25,-.25],base.bounds);
  assert.deepEqual(movedLoop,[[-.25,-.25],[2,-.25],[2,2],[-.25,2],[-.25,-.25]]);
  const pending=[[0,0],[3,0],[3,2],[.14,2]];
  const closedTrace=closeTrace(pending,90,base.bounds);
  assert.deepEqual(closedTrace,[[0,0],[3,0],[3,2],[0,2],[0,0]],'Closing corrects the last leg to the exact first coordinate.');
  assert(isRectangularTrace(closedTrace));
  assert.deepEqual(closeTrace([...pending,[.14,.05]],90,base.bounds),closedTrace,'An existing nearly closed trace welds without an extra short leg.');
  assert.deepEqual(closeTrace(pending.slice(0,3),90,base.bounds),closedTrace,'Three orthogonal corners imply the fourth.');
  assert.equal(closeTrace([[0,0],[1,0],[2,0]],90,base.bounds),null);
  assert.deepEqual(traceSegments(closedTrace).map(segment=>segment.length),[3,2,3,2]);
  const fixedPoint=guidePoint([1.4,.09],{start:[0,0],step:90,length:2.375,bounds:base.bounds,targets});
  assert.deepEqual(fixedPoint.point,[2.375,0]);
  assert(guidePoint([1.4,.09],{start:[0,0],step:90,length:11,bounds:base.bounds,targets}).outside);
  const resized=resizeTraceSegment(closedTrace,0,4.25,base.bounds);
  assert.deepEqual(traceSegments(resized).map(segment=>segment.length),[4.25,2,4.25,2]);
  assert.deepEqual(resizeTraceSegment([[0,0],[3,0],[3,2]],0,4.25,base.bounds),[[0,0],[4.25,0],[4.25,2]]);
  const square=equalizeRectangle(resized,0,base.bounds);
  assert.deepEqual(traceSegments(square).map(segment=>segment.length),[4.25,4.25,4.25,4.25]);
  assert.deepEqual(square[0],square.at(-1));
  assert.equal(resizeTraceSegment(closedTrace,0,100,base.bounds),null);
  const firstStroke=[[0,0],[2,0]], touching=[[2,0],[2,2]], nearby=[[2.06,.04],[2.06,2]];
  assert.deepEqual(connectTrace(firstStroke,touching,90,base.bounds),[[0,0],[2,0],[2,2]],
    'Coincident ends create one shared vertex.');
  assert.deepEqual(connectTrace(firstStroke,nearby,90,base.bounds),[[0,0],[2.06,0],[2.06,2]],
    'The shared joint retains the headings of both lines.');
  const far=[[4,-1],[6,-1]];
  assert.deepEqual(connectTrace(firstStroke,far,90,base.bounds),[[0,0],[2,0],[4,0],[4,-1],[6,-1]],
    'Separated ends get an orthogonal connection and preserve both original traces.');
  assert.deepEqual(connectTrace(firstStroke,far,0,base.bounds),[[0,0],[2,0],[4,-1],[6,-1]]);
  assert.equal(connectTrace(firstStroke,far,90,base.bounds,4),null);
  assert.deepEqual(openEnds(two[0]).map(end=>end.position),firstStroke);
  const closedRow=api.rows(floorSchema.normalize({...base,paintStrokes:[{...rounded,points:closedTrace}]}))[0];
  assert.deepEqual(openEnds(closedRow),[]);
  const inference={start:[0,0],step:automaticDirection,bounds:base.bounds};
  const online=inferFloorPoint([3,.14],inference);
  assert.deepEqual(online.point,[3,0]);
  assert.equal(online.hint.label,'Eje X');
  assert.deepEqual(inferFloorPoint([.06,-1.11],inference).point,[0,-1.11]);
  assert.deepEqual(inferFloorPoint([3,1],inference).point,[3,1],'Automatic mode preserves genuinely diagonal directions.');
  const centered=inferFloorPoint([3.06,2.03],{...inference,start:undefined,targets:{
    midpoints:[{point:[3,2],kind:'midpoint',label:'Punto medio'}],segments:[[[2,2],[4,2]]]}});
  assert.deepEqual(centered.point,[3,2]); assert.equal(centered.hint.label,'Punto medio');
  const crossing=inferFloorPoint([2.02,1.03],{...inference,start:undefined,targets:{segments:[[[2,0],[2,4]],[[0,1],[4,1]]]}});
  assert.deepEqual(crossing.point,[2,1]); assert.equal(crossing.hint.label,'Intersección');
  const edge=[[4,1],[6,3]], acquired=inferFloorPoint([4.5,1.51],{...inference,start:undefined,targets:{segments:[edge]}});
  assert.equal(acquired.references.edge,edge);
  for (const [point,label] of [[[2.07,2],'Paralela'],[[2.08,-2],'Perpendicular']]) {
    const predicted=inferFloorPoint(point,{...inference,reference:acquired.references});
    assert.equal(predicted.hint.label,label);
    assert.equal(predicted.hint.reference,edge);
    assert(Math.abs(Math.abs(predicted.point[0])-Math.abs(predicted.point[1]))<1e-8);
  }
  const alignedPoint=inferFloorPoint([1.76,.02],{...inference,reference:{point:[1.7,2]}});
  assert.deepEqual(alignedPoint.point,[1.7,0]);
  assert.equal(alignedPoint.hint.label,'Alineado con vértice');
  const locked=inferFloorPoint([1,3],{...inference,lock:floorAxis(0),length:2.375});
  assert.deepEqual(locked.point,[2.375,0]); assert(locked.hint.locked);
  assert.equal(closingDirection([[0,0],[3,0],[3,2]],automaticDirection),90);
  assert.equal(closingDirection([[0,0],[2,1],[2,3]],automaticDirection),0);
  const roundedLoop={...rounded,style:'hazard',points:closedTrace};
  const paintModel=floorSchema.paint;
  assert(Math.abs(paintModel.centerlineLength(roundedLoop)-(10-4*.35*(2-Math.PI/2)))<1e-8);
  const pattern=paintModel.paths(roundedLoop), bands=pattern.map(path=>paintModel.lengthOf(path.points));
  assert.equal(pattern.length%2,0,'The closed two-color pattern has a whole number of repetitions.');
  assert(bands.every(band=>Math.abs(band-bands[0])<1e-6));
  assert.deepEqual(pattern[0].points[0],pattern.at(-1).points.at(-1));
  const closedVisual=floorSchema.createVisual(THREE,{...base,paintStrokes:[roundedLoop]});
  closedVisual.updateMatrixWorld(true);
  const closedPaint=closedVisual.children.find(mesh=>mesh.name==='Líneas pintadas');
  assert(new THREE.Raycaster(new THREE.Vector3(.1025,2,.1025),new THREE.Vector3(0,-1,0)).intersectObject(closedPaint).length,
    'The rounded closing corner is rendered in the mesh.');
  assert(!new THREE.Raycaster(new THREE.Vector3(0,2,0),new THREE.Vector3(0,-1,0)).intersectObject(closedPaint).length);

  assert.equal(api.apply(changed,scope),created);assert.equal(created.userData.editorId,id);assert.equal(created.userData.editorDescriptor.texts[0],'ENSAMBLE FINAL');
  const changedGeometry=created.children[0];e.document.undo();assert.equal(JSON.stringify(created.userData.editorDescriptor),before);assert.notEqual(created.children[0],changedGeometry,'Undo rebuilds the real floor visual, not just metadata.');
  e.document.redo();assert.equal(created.userData.editorDescriptor.texts[0],'ENSAMBLE FINAL');
  const saved=await e.document.serialize();validateDocument(saved,()=>{throw Error('No imports');});
  const loaded=harness();await loaded.editor.ready;await loaded.editor.document.load(saved);const restored=loaded.editor.document.getObject(id);assert.deepEqual(restored.userData.editorDescriptor,changed);assert(restored.children[0].userData.industrialFloorObstacleBounds.length===0);
  assert.throws(()=>api.apply(changed,scope),/señalización cambió/);
  e.document.setTransform(created,{position:[2,0,3]});api.apply(changed,api.scope(created));assert.deepEqual(created.position.toArray(),[2,0,3]);
  const good=e.canEditDocument;e.canEditDocument=()=>false;assert.throws(()=>api.apply(changed,scope),/editable/);e.canEditDocument=good;
  e.projectGeneration++;assert.throws(()=>api.apply(changed,scope),/cambió/);e.projectGeneration--;
  assert.throws(()=>floorSchema.normalize({...base,texts:['']}));assert.throws(()=>floorSchema.normalize({...base,texts:Array(floorSchema.MAX_TEXTS+1).fill('x')}));assert.throws(()=>floorSchema.normalize({...base,texts:['a'.repeat(65)]}));assert.throws(()=>floorSchema.normalize({...base,texts:false}));
  const drawn=[],visual=floorSchema.createVisual(THREE,changed,()=>({getContext:()=>({clearRect(){},fillText(t){drawn.push(t);}})}));
  assert(drawn.includes('ENSAMBLE FINAL')&&drawn.includes('DESPACHO 02'));const lettering=visual.children.find(m=>m.material.map);assert.equal(lettering.material.map.image.height,512);assert.equal(lettering.material.map.anisotropy,4);assert(visual.children.length<=8,'Custom texts share the same bounded batches and atlas.');
  const paint=visual.children.filter(mesh=>mesh.name==='Líneas pintadas');assert.equal(paint.length,1);
  const geometry=paint[0].geometry;assert.equal(geometry.attributes.color.count,geometry.attributes.position.count);
  assert(geometry.index.count>18&&paint[0].receiveShadow&&!paint[0].castShadow&&paint[0].userData.industrialFloorMarking);
  const ray=new THREE.Raycaster(new THREE.Vector3(1,2,-4),new THREE.Vector3(0,-1,0));visual.updateMatrixWorld(true);
  const [hit]=ray.intersectObject(paint[0]);assert(hit);
  const range=paint[0].userData.industrialFloorMarks.find(row=>row.first<=hit.faceIndex&&hit.faceIndex<row.end);
  assert.deepEqual(range.mark,{type:'paintStrokes',index:0},'A 3D ray identifies the actual painted stroke inside its shared batch.');
  const cornerVisual=floorSchema.createVisual(THREE,{...base,paintStrokes:[rounded]});
  cornerVisual.updateMatrixWorld(true);
  const cornerPaint=cornerVisual.children.find(mesh=>mesh.name==='Líneas pintadas');
  const cornerRay=new THREE.Raycaster(new THREE.Vector3(1.8975,2,-.1025),new THREE.Vector3(0,-1,0));
  assert(cornerRay.intersectObject(cornerPaint).length,'The curved elbow is present in the selectable 3D geometry.');
  assert(!new THREE.Raycaster(new THREE.Vector3(2.02,2,.02),new THREE.Vector3(0,-1,0)).intersectObject(cornerPaint).length);
  e.projectSync.stop();loaded.editor.projectSync.stop();console.log('Floor plans: arbitrary Spanish labels/signs, editable sizes/positions, bounded atlas, real visual undo/redo, same object identity, save/load/server validation, read-only and stale-project guards passed.');
}
run().catch(e=>{console.error(e);process.exitCode=1;});
