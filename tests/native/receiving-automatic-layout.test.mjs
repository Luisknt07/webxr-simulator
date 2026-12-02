import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
const scenarios=require('../../modules/logistica-industrial/practices/configurable/ReceivingScenarios.cjs');

function verifyReception(mode,caseId,proposalIndex,readers){
 const h=require('../support/load-practice-scenes.cjs')(), f=h.fixture();
 const proposal=scenarios.proposals[proposalIndex];
 let run;
 try{
  const settings={mode,caseId,layout:scenarios.layout(proposal),receivingDesign:scenarios.design({name:proposal.name,readers})};
  const built=h.buildConfigurablePracticeScene(f.document,'hall','CEDI-01',{...settings,scene:f.scene});
  assert.equal(built.manifest.availability.ready,true);
  assert.equal(built.manifest.receiving.readerIds.length,readers);
  f.runtime.start('hall');h.advance(f,.1);
  run=require('../support/run-configurable-receiving.cjs')(h,f,built);
  const world=run.world;
  assert.deepEqual(world.criticalReasons,[]);
  const retained=caseId==='C'?8:0;
  assert.deepEqual([world.sourceUnits,world.receiverUnits,world.retainedUnits,world.finalizedUnits],[0,48-retained,retained,48]);
  if(retained)assert.equal(world.faultRecovered,true);
  assert.equal(world.stageEvidence.length,6);
  assert.equal(run.driving.contacts,0);
  for(const id of built.palletIds)assert.equal(world.ledger.inspections[id].source,'E04');
 }finally{run?.workflow.dispose();if(f.runtime.active)f.runtime.stop();h.releaseGeometry(f);}
}
test('automated receiving reads the actual six dock pallets and separates damaged stock in the edited facility', {timeout:1200000},()=>{
 verifyReception('automatic','C',1,2);
});
test('semiautomatic receiving unloads the priority order using the separated inspection station and three readers', {timeout:1200000},()=>{
 verifyReception('semiautomatic','B',2,3);
});
