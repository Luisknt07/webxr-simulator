'use strict';
// Direct links exercise the static, read-only study player without Studio.
const assert=require('node:assert/strict');
const {staticServer}=require('../../apps/public-viewer/tests/browser.cjs');
const {withBrowser,isolateDemoVideo}=require('./workspace-production.cjs');
const {verifyPublic}=require('../deploy/verify-public.cjs');
const studies=require('../../modules/logistica-industrial/projects/catalog.json').scenes.filter(id=>id!=='vr-robot-dispatch');

async function run(){
  const fixture=await staticServer(verifyPublic().directory);
  const report={exceptions:[],consoleErrors:[],failedRequests:[],responses:[],screenshots:[]};
  fixture.certificate=require('./test-tls.cjs')();
  fixture.chromeArgs=['--mute-audio','--window-size=1280,840'];
  fixture.renderBackend='d3d11';
  const failed=[];
  try{
    await withBrowser(fixture,report,async b=>{
      await isolateDemoVideo(b);
      const url=fixture.origin+'/webxr-simulator/';
      for(const id of studies.filter(id=>process.argv.length<3 || process.argv.includes(id))){
        try{
          await b.send('Page.navigate',{url:url+'?qa='+id+'#demostracion/'+id});
          await b.until(()=>b.evaluate('window.smartTwinViewer?.getStats().primaryRenders>=10 || location.hash==="#escenarios" || !!window.smartTwinViewer?.getStats().frameError').catch(()=>false),id,75000);
          const row=await b.call(()=>{
            const view=window.smartTwinViewer;
            if(!view)throw Error(document.body.innerText.slice(-280));
            const stats=view.getStats();
            return {id:stats.sceneId,clock:view.context.demo.simulation.time,frame:stats.frameError,failure:stats.lastFailure,draws:stats.render.calls};
          });
          assert.equal(row.id,id);
          assert(row.clock>0 && row.draws>0 && !row.failure && !row.frame,JSON.stringify(row));
          if(['inspection-sorting','cedi-packing','industrial-lab-complete','forklift-training','lab-assembly','vr-warehouse-missions'].includes(id))await b.screenshot('study-'+id);
          console.log('OK',id,row.draws);
          await b.evaluate('document.querySelector(".study-back").click()');
          await b.until(()=>b.evaluate('!window.smartTwinViewer && !document.getElementById("module-home").hidden'),'return to projects',20000);
        }catch(error){
          failed.push(id);
          console.error('Error',id,error.message.slice(0,320),JSON.stringify(report.consoleErrors.slice(-1)).slice(0,260));
        }
      }
    });
    assert.deepEqual(failed,[]);
    assert.deepEqual(report.exceptions.slice(0,2),[]);
  }finally{await fixture.close();}
}
run().catch(error=>{console.error(error.stack);process.exitCode=1;});
