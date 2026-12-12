'use strict';
const traffic=require('./PublicDemoTraffic.cjs');
const packingStation=require('../../modules/logistica-industrial/functions/almacenamiento/schema/packing-station.cjs');
const {buildPublicDemoDocks}=require('./PublicDemoDocks.cjs');

function finishArchitecture(document, base, additions, part, batch, solid) {
  const coat = (object, preset, color, repeatX, repeatY) => {
    const behaviors = document.getBehaviors(object).filter(value => value.type !== 'surfaceMaterial');
    document.setBehaviors(object, [...behaviors, {type:'surfaceMaterial',preset,color,repeatX,repeatY}]);
  };
  const floor = base.environment.floor;
  coat(floor,'tile-concrete','#a6c1c5',floor.scale.x / 4,floor.scale.z / 4);
  for (const face of additions.filter(object => /^CEDI · (pared de muelles|dintel de acceso)$/.test(object.name))) {
    coat(face,'wall-panel','#c6b49d',face.scale.x / 4,face.scale.y / 4);
  }
  for (const wall of base.environment.walls.filter(object => object.name.includes('lateral'))) {
    const side = wall.position.x < 0 ? 'oeste' : 'este', x = wall.position.x;
    const length = wall.scale.z, halfLength = length / 2, clearHalf = halfLength - 1.3;
    const sill = 3.72, glassBase = sill + .10, glassTop = 5.28, height = glassTop - glassBase;
    const mid = (glassBase + glassTop) / 2;
    // The low wall keeps the safety notices, whiteboard and access routes on
    // their original solid face. The glazing occupies an actual upper opening.
    document.setTransform(wall,{position:[x,sill / 2,0],scale:[.16,sill,length]});
    coat(wall,'wall-panel','#c6b49d',length / 4,sill / 4);
    const frames = [
      [[x,sill+.05,0],[.16,.1,length]], [[x,(5.6+glassTop)/2,0],[.16,5.6-glassTop,length]]
    ];
    for (const end of [-1,1]) frames.push([[x,mid,end*(halfLength-.65)],[.16,height,1.3]]);
    for (let bay = 1; bay < 6; bay++) frames.push([[x,mid,clearHalf*(bay/3-1)],[.11,height,.07]]);
    batch('CEDI · perfiles del ventanal '+side,'#536772',frames,true,.55);
    // The glazing sits in the outer rebate, behind the five vertical mullions.
    part('CEDI · vidrio del ventanal '+side,'#c7e2e9',[x+Math.sign(x)*.069,mid,0],[.018,height,clearHalf*2],
      [solid(),{type:'surfaceMaterial',preset:'glass',color:'#c7e2e9',opacity:.19,roughness:.16}]);
  }
}

/** Dedicated public recipe. Retain the physical robot/pallet/forklift cell;
 * use the other half of the room for observable carton transfers. */
function buildPublicDemoScene({THREE,schema,document,roomId,scene,base,ConveyorAssembly}) {
  if(!base||!base.robot||!base.pickup||!base.vehicle)throw new Error('Falta la célula de transferencia nativa.');
  const additions=[],machineTypes=['source','robot','conveyor','palletQueue','product','vehicle'];
  const config=object=>document.getBehaviors(object).find(value=>machineTypes.includes(value.type));
  const patch=(object,changes)=>document.setBehaviors(object,document.getBehaviors(object).map(value=>machineTypes.includes(value.type)?Object.assign({},value,changes):value));
  const add=(type,name,variant,values,position)=>{const object=document.addPrefab(roomId,type,variant);patch(object,values);document.setProperty(object,'name',name);document.setTransform(object,{position});additions.push(object);return object;};
  const part=(name,color,position,scale,behaviors=[])=>{const object=document.addPrimitive(roomId,'box',color);document.setProperty(object,'name',name);document.setTransform(object,{position,scale});document.setBehaviors(object,behaviors);additions.push(object);return object;};
  const solid=()=>schema.defaultBehavior('collision');
  const finish=color=>Object.assign(schema.defaultBehavior('surfaceMaterial'),{preset:'custom',color,roughness:.88,metalness:0,colorMapMode:'none'});
  // Replace the isolated lane, the empty guide and the solid front wall.
  base.objects.slice().filter(object=>/guía de la práctica|pasillos y textos editables|pared frontal|pared posterior/.test(object.name)).forEach(object=>{document.remove(object);base.objects=base.objects.filter(value=>value!==object);});

  const source=add('source','01 · recepción y admisión de productos',undefined,{
    running:true,autoGenerate:false,initialCount:0,totalLimit:32,capacity:2,interval:3,delivery:'automatic',withPanel:false,loadMode:'individual',generationMode:'sequence',
    catalog:JSON.stringify([
      {id:'demo-carton-natural',name:'Caja de recepción',type:'box',variant:'box-small',width:.3,depth:.3,height:.22,mass:2,base:'flat',color:'#b98d53',quality:'good',defect:'none'},
      {id:'demo-carton-blue',name:'Caja de clasificación azul',type:'box',variant:'box-small',width:.28,depth:.28,height:.24,mass:2,base:'flat',color:'#4e8c9d',quality:'good',defect:'none'},
      {id:'demo-crate',name:'Caja plástica retornable',type:'crate',variant:'crate',width:.3,depth:.3,height:.22,mass:2,base:'rigid',color:'#537f59',quality:'good',defect:'none'}
    ])
  },[-6.7,1,-6.8]);
  const belts=[
    add('conveyor','DEMOSTRACIÓN · 01 banda de alimentación','belt-start',{length:2.4},[0,1,0]),
    add('conveyor','DEMOSTRACIÓN · 02 transferencia a rodillos','roller-middle',{length:1.8},[0,1,0]),
    add('conveyor','DEMOSTRACIÓN · 03 curva de transferencia','belt-curve-left',{radius:.95,curveAngle:90},[0,1,0]),
    add('conveyor','DEMOSTRACIÓN · 04 banda de descarga de cajas','belt-end',{length:1.2},[0,1,0])
  ];
  belts.forEach((belt,index)=>patch(belt,{powered:true,running:true,autoSpawn:false,withPanel:index===0,withSensors:index===0,width:.65,supportHeight:1,speed:.32,maxPackages:6,maxLoad:25,clearance:.6}));
  // Keep the native robot workbench: its deck and input port share the
  // conveyor height. A floor pallet queue would force the robot below it.
  const receiver=base.source;
  const receivingRotation=receiver.quaternion.clone();
  patch(receiver,{running:true,withPanel:false,autoGenerate:false,initialCount:0,totalLimit:8,capacity:1,delivery:'manual'});
  const assembly=new ConveyorAssembly({document,roomId,root:document.getRoot(roomId),ctx:{scene},hooks:{renderScene:scene},assemblyMessage(){}}),transferLinks=[];
  try{const chain=[source,...belts,receiver];for(let i=1;i<chain.length;i++){
    const from=chain[i-1],to=chain[i];
    if(!assembly.align(from,'output',to,'input')||!assembly.connect(assembly.pair(to,'input',from,'output')))throw new Error('No se pudo conectar la línea de cajas: '+from.name);
    transferLinks.push({source:from.userData.editorId,sourcePort:'output',target:to.userData.editorId,targetPort:'input'});
  }}finally{assembly.clear();}

  // One physical flow: arriving cartons become the robot's actual input.
  // Preserve every native port, custody transfer and articulated robot joint.
  const turn=receivingRotation.multiply(receiver.quaternion.clone().inverse()),origin=receiver.position.clone();
  for(const object of [source,...belts,receiver]){
    object.quaternion.premultiply(turn);
    document.setTransform(object,{position:object.position.clone().sub(origin).applyQuaternion(turn).add(new THREE.Vector3(-1.3,1,1.3)).toArray(),rotation:object.rotation.toArray().slice(0,3)});
  }
  patch(base.robot,{sourceId:receiver.userData.editorId,withPanel:false});base.source=source;
  transferLinks.push({source:receiver.userData.editorId,sourcePort:'output',target:base.robot.userData.editorId,targetPort:'input'});
  document.setProperty(receiver,'name','02 · mesa de recepción del robot');
  document.setProperty(base.robot,'name','02 · robot de paletizado');
  document.setProperty(base.palletizer,'name','03 · formación de pallets de cuatro cajas');
  document.setProperty(base.pickup,'name','04 · recogida de pallets con montacargas');
  const staging=base.destination;document.setProperty(staging,'name','Preparación · bahías de pallets para despacho');
  patch(base.palletizer,{palletizeLimit:8});
  // Present the two wide pockets to the marked R1 approach at the outlet.
  document.setTransform(base.palletizer,{rotation:[0,-Math.PI/2,0]});
  document.setTransform(base.vehicle,{position:traffic.HOME.position.slice(),rotation:[0,traffic.HOME.yaw,0]});
  // Centre both real tines in the 1.20 m pallet's front pockets. The compact
  // transfer template's 0.312 m spacing hugs their inner edges in this cell.
  patch(base.vehicle,{forkSpread:.48,liftSpeed:.5,speed:.95,reverseSpeed:.6,acceleration:.35,accelerationJerk:.25,
    waypointsJson:traffic.waypoints(config(base.vehicle).sourceId,config(base.vehicle).outputId)});

  const rack=add('palletQueue','DEMOSTRACIÓN · rack doble de tres niveles A01 / R01','selective',Object.assign({},schema.warehouseRacks.defaults('selective'),{
    running:true,withPanel:false,rackBays:2,rackLevels:3,rackColumns:2,rackBayWidth:3,rackBaseHeight:.3,rackLevelHeight:1.25,rackSlotDepth:1.1,
    rackAisleCode:'A01',rackRowCode:'R01',rackAssignments:'[]',acceptsPallets:true,delivery:'manual',autoRelease:false
  }),[7.5,1,-6]);
  const rackLayout=schema.warehouseRacks.layout(config(rack)),rackStock=[];
  for(const [bay,level,column]of [[0,0,0],[1,0,1],[0,1,1],[1,2,0]]){
    const sku='DEMO-STOCK-'+String(rackStock.length+1).padStart(2,'0');
    const pallet=add('product',sku+' · pallet de reserva · 4 cajas / 33 kg','pallet-loaded',{
      sourceId:rack.userData.editorId,sku,productType:'pallet',loadMode:'pallet',units:4,mass:33,manualUnpacking:true,width:1.2,depth:.8,height:.72,
      palletType:'euro-1200x800',palletMaterial:'wood',contents:'boxes',color:'#b69a6e'
    },[0,0,0]);
    const cell=rackLayout.cells.find(value=>value.bay===bay&&value.level===level&&value.column===column);
    pallet.updateWorldMatrix(true,true);const bounds=new THREE.Box3().setFromObject(pallet),center=bounds.getCenter(new THREE.Vector3());
    document.setTransform(pallet,{position:[rack.position.x+cell.position[0]-center.x,rack.position.y+cell.position[1]+.005-bounds.min.y,rack.position.z+cell.position[2]-center.z]});rackStock.push(pallet);
  }

  const dockLayout=buildPublicDemoDocks({THREE,schema,document,roomId,additions,part}),receivingDock=dockLayout.docks[0],dispatchDock=dockLayout.docks[1],incomingStock=[];
  base.destination=dispatchDock.queue;base.receiver=base.destination;
  base.links=base.links.map(link=>link.source===base.vehicle.userData.editorId&&link.target===staging.userData.editorId?{...link,target:base.destination.userData.editorId}:link);
  patch(base.vehicle,{outputId:base.destination.userData.editorId,waypointsJson:traffic.waypoints(config(base.vehicle).sourceId,base.destination.userData.editorId)});
  const inboundLayout=schema.palletQueues.layout(config(receivingDock.queue));receivingDock.queue.updateWorldMatrix(true,true);
  for(const bayIndex of [1,2]){
    const sku='REC-01-P'+(bayIndex===2?'01':'02'),pallet=add('product',sku+' · pallet del camión de llegada · 4 cajas / 33 kg','pallet-loaded',{
      sourceId:receivingDock.queue.userData.editorId,sku,productType:'pallet',loadMode:'pallet',units:4,mass:33,manualUnpacking:true,width:1.2,depth:.8,height:.72,
      palletType:'euro-1200x800',palletMaterial:'wood',contents:'boxes',color:bayIndex===2?'#72919b':'#b69a6e'
    },[0,0,0]);
    const anchor=new THREE.Vector3().fromArray(inboundLayout.pallets[bayIndex].position).applyMatrix4(receivingDock.queue.matrixWorld);
    pallet.updateWorldMatrix(true,true);const bounds=new THREE.Box3().setFromObject(pallet),center=bounds.getCenter(new THREE.Vector3());
    document.setTransform(pallet,{position:[anchor.x-center.x,anchor.y+.005-bounds.min.y,anchor.z-center.z]});incomingStock.push(pallet);
  }
  // Face the pedestrian aisle from the side of the intake table.
  const consoleX=source.position.x-1.24,consoleZ=source.position.z-.35;
  const dashboard=part('Supervisión · dashboard de recepción y producción','#152d38',[consoleX,1.56,consoleZ],[2.08,1.17,.018],[Object.assign(solid(),{enabled:false}),Object.assign(schema.defaultBehavior('lineMonitor'),{targetId:source.userData.editorId,scope:'line',stationView:'receiving',title:'RECEPCIÓN · ENTRADA DE CAJAS',refreshHz:2})]);
  document.setTransform(dashboard,{rotation:[0,-Math.PI/2,0]});

  const floor=document.addIndustrialFloorPresentation(roomId,{...traffic.markings(),type:'industrialFloor',version:1,bounds:[-9,-10,15,10],floorY:0,
    walkways:[[-7.6,-9.5,-6,10],[-6,6.9,9.8,8.4]],
    zones:[[-2.7,-4.3,6.5,2.6],[-5.5,-5.8,-3.2,1.7],[4.0,-8.0,10.6,-4.6],[-1.5,-7.6,1.7,-5.9]],bays:[[7.5,3,10.8,5.8],[6.5,-9.65,10.3,-8.15]],crossings:[[8,5.9,10.8,6.9]],
    arrows:[[-6.8,-8,Math.PI],[-6.8,-3,Math.PI],[-6.8,3,Math.PI],[-3.5,7.6,Math.PI/2],[2,7.6,Math.PI/2],[7,7.6,Math.PI/2],[-6.8,9.1,Math.PI]],
    texts:['02 PALETIZADO','01 LLEGADA DE CAJAS','05 ALMACEN A01','06 DESPACHO','INGRESO','SALIDA','RUTA PEATONAL','04 RECOGIDA','CONTROL DE LÍNEA','R1 RECOGIDA','R2 ALMACEN','R3 DESPACHO','ALTO','RUTA MONTACARGAS','PUESTO INICIAL','PASO LENTO','PROHIBIDO EL PASO','CRUCE DE MONTACARGAS','MUELLE 01 · RECEPCIÓN','MUELLE 02 · DESPACHO','PREPARAR RECEPCIÓN','PREPARAR DESPACHO','R4 RECEPCIÓN'],
    labels:[[1.3,2.1,0,3,.45,8],[-4.3,-7.4,0,3.5,.45,9],[7.5,-4.7,0,3,.45,10],[9.1,5.4,0,3.1,.4,29],[12.4,-8.9,0,2.7,.4,26],[12.4,8.9,Math.PI,2.7,.4,27],[1.5,7.9,0,3.8,.4,14],[5,2,0,2.2,.35,15],[consoleX+.65,consoleZ-1.23,0,1.7,.26,16],[8.4,-9.2,0,2.8,.35,28],[-6.8,9.25,0,1.3,.3,13],
      [9.1,-1.35,0,2,.25,17],[7.5,-3,0,2.3,.35,18],[12.4,5.1,Math.PI,2.3,.35,19],[12.4,-5.3,0,2.2,.3,30],[8.6,0,Math.PI/2,.9,.3,20],[12.6,-.4,Math.PI/2,2.2,.3,21],[12.4,3.35,0,2.6,.25,22],[12.4,-4.15,0,1.9,.25,23]],
    // Pedestrian / warehouse boards lie on the inner wall faces. Access
    // prohibition and vehicle crossing are painted at their floor boundary.
    signs:[[-8.92,7.8,Math.PI/2,0,4,1.75,1],[6.35,3.8,0,1,25],[-1.65,2.95,0,2,24],[14.92,-2.8,-Math.PI/2,5,18,1.75,1],[14.92,2.7,-Math.PI/2,5,19,1.75,1],[14.92,.2,-Math.PI/2,1,23,1.75,1],[12.4,-9.92,0,5,26,4.65,1],[12.4,9.92,Math.PI,5,27,4.65,1]]});
  document.setProperty(floor,'name','DEMOSTRACIÓN · rutas R1/R2/R3/R4, muelles y recorrido peatonal');additions.push(floor);
  const doors=dockLayout.doors;
  const message=(title,text,position,width=1.3,options)=>part('Guía · '+title,'#172d42',position,[width,.625*width,.025],[Object.assign(schema.defaultBehavior('info'),{
    title,text,messageType:'guide',presentation:'contextual',width,revealDistance:4.5,fadeDistance:.65,fadeTime:.22,gazeAngle:105,fontSize:.045
  },options)]);
  // A separate manual station uses native open cargo and individual bodies.
  part('Embalaje manual · tablero de trabajo','#52626b',[.1,.88,-6.8],[2.8,.08,1.2],[solid()]);
  for(const x of [-1.1,1.3])for(const z of [-7.25,-6.35])part('Embalaje manual · pata de mesa','#354854',[x,.42,z],[.07,.84,.07],[solid()]);
  const workpiece=(name,variant,values,x,z)=>{const object=add('product','Mesa de embalaje · '+name,variant,values,[x,1,-6.8]);object.updateWorldMatrix(true,true);const box=new THREE.Box3().setFromObject(object);document.setTransform(object,{position:[x,.925-box.min.y+object.position.y,z]});return object;};
  const packingBox=workpiece('caja abierta para llenado','tote',{sku:'PACK-BOX',productType:'tote',mass:.7,units:1,loadMode:'individual',packingEnabled:true,width:.4,depth:.3,height:.24,color:'#b4976b'},.85,-6.8),packingUnits=[];
  for(let i=0;i<12;i++)packingUnits.push(workpiece('botella '+(i+1),'bottle',{sku:'PACK-BOTTLE-'+(i+1),productType:'bottle',mass:.35,units:1,loadMode:'individual',width:.075,depth:.075,height:.18,color:'#75a7b7'},-.95+(i%4)*.13,-7.12+Math.floor(i/4)*.15));
  for(let i=0;i<4;i++)packingUnits.push(workpiece('pieza pequeña '+(i+1),'cylinder',{sku:'PACK-PART-'+(i+1),productType:'cylinder',mass:.15,units:1,loadMode:'individual',width:.06,depth:.06,height:.06,color:'#d6b34a'},-.95+i*.13,-6.45));
  const twoHandBox=workpiece('caja para dos manos · 12 kg','box-small',{sku:'PACK-TWO-HANDS',productType:'box',mass:12,units:1,loadMode:'individual',width:.5,depth:.32,height:.24,color:'#6c8b9c'},0,-6.8);
  const messages=[
    message('Inicio · recepción','REC-01 tiene dos pallets para descargar con el montacargas. Llévalos a almacén o a preparación. Para alimentar al robot, usa el panel junto a la entrada de las bandas, por el pasillo verde. DES-01 recibe los pallets que vas a cargar.',[14.7,1.6,-9]),
    message('Llegada y recepción de cajas','En el panel junto a la mesa de entrada, pulsa Preparar lote y luego Autorizar entradas. Las cajas pasan por la banda, los rodillos y la curva hasta el robot. Desde el mismo puesto puedes pausar las llegadas e inspeccionar las cargas.',[-5.3,1.6,2.2]),
    message('Una célula de paletizado','El robot agrupa las cajas recibidas en pallets de cuatro. Puedes cerrar un pallet parcial desde el panel cuando el robot libere la carga. Se conservan las mismas cajas y su masa. Observa desde fuera de la demarcación.',[-2.65,1.6,1.8]),
    message('Recogida y transporte','Agarra y gira el volante con izquierda o derecha. Gatillo derecho: acelerar. Izquierdo: frenar. A derecho: avance/reversa detenido y con el acelerador suelto. R1: recogida; R2: almacén; R3: cargar DES-01; R4: descargar REC-01. Inserta las horquillas y eleva; baja hasta apoyar y retíralas para dejar el pallet. Transporta bajo y con suavidad.',[14.7,1.6,1.2]),
    message('Almacén A01 / R01','Doce ubicaciones reales en tres niveles alcanzables por este montacargas. Acerca el pallet a un hueco libre, nivela y baja hasta que descanse en las vigas. Después retrocede para retirar las horquillas. También puedes llevarlo a DESPACHO.',[14.7,1.6,-4.1]),
    message('Fin · despacho','Carga el pallet dentro del camión DES-01: empieza por la posición del fondo y retírate en reversa. Inspecciona la carga y confirma Expedir en el panel para registrar su salida. Las bahías laterales sirven para preparar el siguiente pallet.',[14.7,1.6,8.0]),
    message('Embalaje manual','Inicia el reto en el reloj. Escanea y empaca tres productos por caja. Pide productos, cajas y cinta en el panel de abastecimiento junto a esta mesa.',[-1.0,.72,-6.185],.60,{revealDistance:1.25,gazeAngle:38,fontSize:.028})
  ];
  for(const index of [3,4])document.setTransform(messages[index],{rotation:[0,-Math.PI/2,0]});
  // Hang the thin display from the outside rail, leaving the active face clear.
  const table=schema.productSources.layout(config(source));
  const rail=new THREE.Vector3(0,-.13,table.width/2-.05).applyQuaternion(source.quaternion).add(source.position);
  const screenBottom=dashboard.position.y-dashboard.scale.y/2,armStart=consoleX+.005;
  for(const [index,offset]of [-.40,.40].entries()){
    part('Puesto de operación · brazo lateral '+(index+1),'#3d505b',[(armStart+rail.x)/2,(screenBottom+rail.y+.07)/2,consoleZ+offset],[rail.x-armStart,.088,.10],[solid()]);
  }
  // Append after operating equipment so published machine and descendant IDs
  // stay stable for existing dashboards, saved rooms and invitations.
  finishArchitecture(document,base,additions,part,dockLayout.batch,solid);
  const packingBoxes=[packingBox];
  for(const [x,z] of [[.83,-7.20],[.83,-6.38],[.27,-7.20]]){
    const number=packingBoxes.length+1;
    packingBoxes.push(workpiece('caja de embalaje '+number,'tote',{...config(packingBox),sku:'PACK-BOX-'+number},x,z));
  }
  const packingPallet=add('palletQueue','Embalaje · pallet de suelo para cuatro cajas',undefined,{
    ...packingStation,packingRackId:rack.userData.editorId
  },[2.8,1,-6.5]);
  const scannerDock=require('../../modules/logistica-industrial/functions/almacenamiento/schema/warehouse-scanner.cjs').addDock(document,roomId,[1.32,.932,-6.42]);
  additions.push(scannerDock);
  const packingSupply=add('source','Embalaje · bandeja de reposición',undefined,{
    running:true,autoGenerate:false,initialCount:0,totalLimit:0,capacity:24,delivery:'manual',withPanel:false,
    loadMode:'individual',generationMode:'sequence',
    catalog:JSON.stringify(require('../../modules/logistica-industrial/functions/flujo-materiales/schema/packing-supplies.cjs').catalog)
  },[-2.23,.92,-6.8]);
  patch(packingPallet,{packingSupplySourceId:packingSupply.userData.editorId,packingTapePerRoll:6});
  const monitors=[dashboard];
  function stationPanel(target,title,position,yaw=0,stationView='station') {
    const behavior=Object.assign(schema.defaultBehavior('lineMonitor'),{targetId:target.userData.editorId,scope:'module',stationView,title,refreshHz:2});
    const panel=part('Panel de estación · '+title,'#152d38',position,[1.72,.968,.018],[Object.assign(solid(),{enabled:false}),behavior]);
    document.setTransform(panel,{rotation:[0,yaw,0]});
    monitors.push(panel);
  }
  stationPanel(packingSupply,'EMPAQUE · ABASTECIMIENTO',[-2.15,1.62,-7.67],0,'packing');
  stationPanel(base.robot,'ROBOT · TRANSFERENCIA',[-2.2,1.65,2.35]);
  stationPanel(base.palletizer,'PALETIZADO',[2.1,1.65,2.75]);
  stationPanel(base.pickup,'RECOGIDA DE PALLETS',[4.9,1.65,2.75]);
  stationPanel(rack,'ALMACENAMIENTO · A01',[4.05,1.62,-8.18],-Math.PI/2);
  stationPanel(staging,'PREPARACIÓN · DESPACHO',[7.05,1.62,4.75],-Math.PI/2);
  stationPanel(receivingDock.queue,'MUELLE · RECEPCIÓN',[10.07,1.62,-9.6]);
  stationPanel(dispatchDock.queue,'MUELLE · DESPACHO',[10.3,1.62,9.6],Math.PI);
  const studio=document.studio||{},existingIds=new Set(document.getObjects(roomId).map(object=>object.userData.editorId));
  document.setStudio({environments:(studio.environments||[]).map(value=>value.roomId===roomId?Object.assign({},value,{sky:'day',skyColor:'#a8c5d3',horizonColor:'#e3e5df',groundColor:'#87908e',sunColor:'#ffefd7',sunIntensity:1.05,ambientIntensity:.45,exposure:.98}):value),
    groups:(studio.groups||[]).map(group=>Object.assign({},group,{members:group.members.filter(id=>existingIds.has(id))})).concat({id:'public-demo-transfer-hall',name:'Demostración · transferencia de cajas y recorrido',roomId,members:additions.map(object=>object.userData.editorId)})});
  base.objects.push(...additions);base.conveyors.push(...belts);base.sources.push(source,packingSupply);base.receivers.push(rack,receivingDock.queue,dispatchDock.queue);base.links.push(...transferLinks);
  return Object.assign(base,{publicDemo:true,transfer:{source,belts,receiver,expectedUnits:8},rack,stock:rackStock[0],rackStock,rackLayout,incomingStock,staging,docks:dockLayout.docks,monitors,dashboard,doors,messages,packingBox,packingBoxes,packingPallet,packingSupply,packingUnits,twoHandBox,floorPresentation:floor,traffic});
}
module.exports={buildPublicDemoScene};
