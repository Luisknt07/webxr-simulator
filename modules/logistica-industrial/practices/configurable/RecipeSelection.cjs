'use strict';
// Settings and availability shared by the catalogue, runtime and API. No scene or source-book dependency.
const cediOperatingData=require('./CediOperatingData.cjs');
const receivingScenarios=require('./ReceivingScenarios.cjs');
const MODES=['manual','semiautomatic','automatic'];
// Only a bounded native end-to-end regression can add a prepared baseline.
// Alternative machines, positions, cases and automation need their own proof.
const VERIFIED_MATERIAL=Object.freeze({
 'CEDI-01':'tests/native/configurable-practice-receiving-native.test.mjs','CEDI-02':'tests/native/practice-putaway-native.test.mjs','CEDI-03':'tests/framework/configurable-practice-material-fixtures.test.mjs','CEDI-04':'tests/framework/practice-packing-native.test.mjs','CEDI-05':'tests/framework/practice-dispatch-native.test.mjs',
 'SF-01':'tests/native/configurable-practice-raw-receiving-native.test.mjs','SF-02':'tests/framework/practice-kit-native.test.mjs','SF-03':'tests/native/practice-machining-native.test.mjs',
 'SF-04':'tests/framework/practice-assembly-native.test.mjs','SF-05':'tests/framework/practice-packing-native.test.mjs'
});
const clone=value=>JSON.parse(JSON.stringify(value));
const plain=value=>value&&typeof value==='object'&&!Array.isArray(value)&&[Object.prototype,null].includes(Object.getPrototypeOf(value));
const MODE_ALIAS={M:'manual',S:'semiautomatic',A:'automatic'};
function availability(id,mode='manual',options={}){
 if(!Object.hasOwn(VERIFIED_MATERIAL,id))throw Error('Práctica configurable no disponible: '+id);
 mode=MODE_ALIAS[mode]||mode;if(!MODES.includes(mode))throw Error('Modalidad de práctica inválida.');
 const caseId=options.caseId||'A';
 const selections=options.equipmentSelections||{},layout=options.layout||{preset:'prepared',overrides:[]};
 const prepared=Object.keys(selections).length===0&&layout.preset==='prepared';
 const ready=prepared&&(id==='CEDI-01'?(layout.overrides||[]).every(receivingScenarios.positionAllowed):mode==='manual'&&caseId==='A'&&!(layout.overrides||[]).length);
 const reasons=ready?[]:[VERIFIED_MATERIAL[id]?'El caso A manual preparado tiene una operación material comprobada. Esta selección de caso, automatización, equipos o posiciones requiere su propia validación fin a fin antes de evaluarse.':'Esta práctica conserva el montaje y los materiales de referencia; su operación completa requiere validación nativa antes de evaluarse.'];
 const evidence=id==='CEDI-01'&&mode!=='manual'?'tests/native/receiving-automatic-layout.test.mjs':VERIFIED_MATERIAL[id];
 return {practiceId:id,mode,canConfigure:true,ready,reasons,scope:ready?(id==='CEDI-01'?'native-six-pallet-receiving':'native-material-workflow'):'source-faithful-native-configuration',evidence:ready?evidence:null};
}
function normalizedOptions(options){
 if(!plain(options))throw Error('La configuración debe ser un objeto de selectores.');
 const mode=MODE_ALIAS[options.mode]||options.mode||'manual',caseId=options.caseId||'A',difficulty=options.difficulty===undefined?1:Number(options.difficulty);
 if(!MODES.includes(mode)||!['A','B','C'].includes(caseId)||!Number.isInteger(difficulty)||difficulty<1||difficulty>3)throw Error('Caso, dificultad o automatización inválidos.');
 const executionMode=options.executionMode||'isolated',evaluation=options.evaluation||'practice',device=options.device||'desktop';
 if(!['isolated','campaign'].includes(executionMode)||!['practice','assessed'].includes(evaluation)||!['desktop','mobile','vr'].includes(device))throw Error('Configuración de ejecución inválida.');
 const equipmentSelections=options.equipmentSelections===undefined?{}:options.equipmentSelections;if(!plain(equipmentSelections)||Object.keys(equipmentSelections).length>24||Object.values(equipmentSelections).some(value=>typeof value!=='string'||!/^equipment\.[a-z0-9.-]{1,110}$/.test(value)))throw Error('Selección de equipos inválida.');
 const layout=options.layout===undefined?{preset:'prepared',overrides:[]}:options.layout;if(!plain(layout)||Object.keys(layout).some(key=>!['preset','overrides'].includes(key))||layout.preset!=='prepared'||!Array.isArray(layout.overrides)||layout.overrides.length>24)throw Error('Layout de práctica inválido.');
 if(layout.overrides.some(row=>!plain(row)||Object.keys(row).some(key=>!['alias','x','z','yaw'].includes(key))||typeof row.alias!=='string'||!/^E\d{2}$/.test(row.alias)||!Number.isFinite(row.x)||!Number.isFinite(row.z)||Math.abs(row.x)>250||Math.abs(row.z)>250||row.yaw!==undefined&&(!Number.isFinite(row.yaw)||Math.abs(row.yaw)>360))||new Set(layout.overrides.map(row=>row.alias)).size!==layout.overrides.length)throw Error('Posiciones de layout inválidas.');
 if(options.helps!==undefined&&(!plain(options.helps)||Object.keys(options.helps).some(key=>!['text','voice','hints'].includes(key))))throw Error('Ayudas de práctica inválidas.');
 const helps=Object.assign({text:true,voice:false,hints:'guided'},options.helps||{});if(typeof helps.text!=='boolean'||typeof helps.voice!=='boolean'||!['guided','on-request','none'].includes(helps.hints))throw Error('Ayudas de práctica inválidas.');
 const result={mode,caseId,difficulty,executionMode,evaluation,device,equipmentSelections:clone(equipmentSelections),layout:clone(layout),helps};
 if(options.receivingDesign!==undefined)result.receivingDesign=receivingScenarios.design(options.receivingDesign);
 if(options.cediData!==undefined)result.cediData=cediOperatingData.normalize(options.cediData);
 return result;
}
module.exports={MODES,VERIFIED_MATERIAL,availability,normalizedOptions};
