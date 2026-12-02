'use strict';
const source=require('./data/source.json');
const cediOperatingData=require('./CediOperatingData.cjs');
const selection=require('./RecipeSelection.cjs');
const {MODES,VERIFIED_MATERIAL,normalizedOptions}=selection;
const GUARDS=['identify','prepare','operate','inspect','deliver','close'];
const MODULE_ID='sector.logistics-industrial';
const clone=value=>JSON.parse(JSON.stringify(value));
const FIXTURES={
 'CEDI-01':{pallets:6,boxesPerPallet:8,boxes:48,unitMassKg:5,palletTareKg:20,palletMassKg:60,outputPositions:2},
 'CEDI-02':{pallets:6,boxesPerPallet:8,boxes:48,replenishmentBoxes:8,outputPositions:2},
 'CEDI-03':{orders:3,boxesPerOrder:4,boxes:24,pickedBoxes:12,totes:3},
 'CEDI-04':{orders:3,boxes:12,emptyPallets:2,boxesPerPallet:6,boxLabels:12,palletLabels:2},
 'CEDI-05':{pallets:2,boxesPerPallet:6,boxes:12,outputPositions:2},
 'SF-01':{rawBodies:12,lids:12,screws:48,inboundLoads:2,sets:12},
 'SF-02':{rawBodies:12,lids:12,screws:48,kits:3,bodiesPerKit:4,lidsPerKit:4,screwsPerKit:16,containers:3},
 'SF-03':{rawBodies:12,processedBodies:12,fixture:1,tool:1},
 'SF-04':{machinedBodies:12,lids:12,screws:48,sets:12},
 'SF-05':{finishedSets:12,cartons:12,boxLabels:12,emptyPallets:1,palletLabels:1,boxesPerPallet:12}
};
function entry(id){const row=source.records.find(row=>row.id===id);if(!row)throw Error('Práctica configurable no disponible: '+id);return row;}
function availability(id,mode='manual',options={}){
 const row=entry(id),result=selection.availability(id,mode,options),description=row.modes[result.mode];
 return {...result,sourceMode:description.name,humanResponsibilities:description.actorsText};
}
function plan(id,options={}){
 const row=entry(id),settings=normalizedOptions(options),fixture=clone(FIXTURES[id]),availabilityValue=availability(id,settings.mode,settings);
 if(id!=='CEDI-01'&&settings.receivingDesign)throw Error('El diseñador de recepción corresponde a CEDI-01.');
 if(id.startsWith('CEDI-'))settings.cediData=cediOperatingData.normalize(settings.cediData);
 else if(settings.cediData!==undefined)throw Error('Los datos operativos del CEDI no se aplican a Smart Factory.');
 if(options.requireReady&&!availabilityValue.ready)throw Error(availabilityValue.reasons.join(' '));
 const units=id==='CEDI-03'?fixture.pickedBoxes:id==='SF-02'?fixture.kits:fixture.boxes||fixture.rawBodies||fixture.finishedSets||fixture.sets;
 // A material fixture belongs to the source practice; a generic old batch UI
 // must not silently replace six physical pallets by four anonymous boxes.
 if(options.units!==undefined&&Number(options.units)!==units)throw Error('La práctica utiliza su lote de fuente: '+units+' unidades.');
 const result=Object.assign({version:2,id,key:row.key,title:row.title,domain:row.domain,moduleId:MODULE_ID,kind:'configurable',units,expectedUnits:units,fixture,objective:row.objective,initialConditions:row.fixtureText,fixtureText:row.fixtureText,sourceRow:clone(row),interiorArea:clone(row.interiorArea),referenceLayout:{area:clone(row.interiorArea),coordinateMapping:'table-centres; X=x-width/2, Z=y-depth/2',equipment:clone(row.modes[settings.mode].equipment)},diagrams:clone(row.diagrams),sourceSha256:source.sources[1].sha256,sourceHashes:source.sources.map(s=>({filename:s.filename,sha256:s.sha256})),steps:row.steps.map((step,index)=>Object.assign({},step,{guard:GUARDS[index]})),modeDescription:clone(row.modes[settings.mode]),difficultyDescription:{id:'D'+settings.difficulty,name:['Guiada','Configurable','Diagnóstico y mejora'][settings.difficulty-1],text:'La dificultad es independiente de la automatización y del caso elegido.'},casesText:row.casesText,caseDescription:settings.caseId==='A'?'Caso base sin daños ni fallos aleatorios.':settings.caseId==='B'?'Alternativa compatible: comparar sin crear otra práctica.':row.casesText,result:row.result,indicators:clone(row.indicators),allowedChanges:row.allowedChanges,continuity:row.continuity,availability:availabilityValue,limits:'Escenario didáctico con activos y custodia nativos. Las cotas de fuente son hipótesis; no certifica equipos OEM, seguridad industrial ni rendimiento físico del visor.'},settings);
 if(id.startsWith('CEDI-')){result.operatingData=cediOperatingData.manifest(settings.cediData,id);result.operatingGuide=cediOperatingData.operationalGuide(settings);}
 if(id==='CEDI-01'){
  result.steps=result.steps.map((step,index)=>({...step,action:cediOperatingData.receivingScenarios.guidance(settings,index)}));
 }
 const bindings=require('./LayoutBindings.cjs');result.layoutBindings=bindings.bindings(result);
 const aliases=new Set(result.layoutBindings.map(r=>r.alias));for(const key of Object.keys(settings.equipmentSelections))if(!aliases.has(key))throw Error('El alias elegido no pertenece al montaje: '+key);
 for(const row of settings.layout.overrides)if(!aliases.has(row.alias))throw Error('El alias de posición no pertenece al montaje: '+row.alias);
 return result;
}
function workflowRequirements(value){const p=typeof value==='string'?plan(value):value,aliases=p.layoutBindings.map(row=>row.alias);return p.steps.map((step,index)=>({id:step.id,guard:step.guard,title:step.title,action:step.action,eventId:p.id.toLowerCase()+'-stage-'+(index+1),requiredEvent:p.id.toLowerCase()+'-stage-'+(index+1),actorAliases:(p.id==='CEDI-01'?[['E01','E02','E08'],['E01','E02','E03'],['E03','E04'],['E04','E05','E07'],['E04','E08'],['E07','E08']]:Array(6).fill(aliases))[index]}));}
function list(){return source.records.map(row=>({id:row.id,key:row.key,title:row.title,domain:row.domain,objective:row.objective,moduleId:MODULE_ID,cases:['A','B','C'],modes:MODES.slice(),availability:MODES.map(mode=>availability(row.id,mode)),steps:row.steps.map((step,index)=>Object.assign({},step,{guard:GUARDS[index]})),fixtureText:row.fixtureText,diagrams:clone(row.diagrams)}));}
module.exports={version:2,MODES,GUARDS,MODULE_ID,FIXTURES,VERIFIED_MATERIAL,entry,list,plan,availability,workflowRequirements,matrix:()=>list().map(row=>({id:row.id,modes:row.availability})),normalizedOptions};
