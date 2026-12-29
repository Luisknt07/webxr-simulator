'use strict';
const path=require('node:path');
const fs=require('node:fs');
const assert=require('node:assert/strict');
const {staticServer}=require('../../apps/public-viewer/tests/browser.cjs');
const {withBrowser,isolateDemoVideo}=require('./workspace-production.cjs');

async function run(){
  const {distribute}=await import('../modules/distribution.mjs');
  const {dir,bytes,skipped}=distribute(['artes']);
  const site=path.join(dir,'public');
  assert.deepEqual(fs.readdirSync(path.join(dir,'registry/modules')).sort(),['artes','package.json']);
  assert.deepEqual(fs.readdirSync(path.join(site,'covers')).sort(),['artes-paisaje.png','artes.jpg','artes.png','lobby-artes.webp']);
  assert.deepEqual(fs.readdirSync(path.join(site,'projects/smarttwin/scenes')).sort(),['catalog.json','original-hall.json']);
  assert(!fs.readFileSync(path.join(site,'config.js'),'utf8').includes('industrial-lab-complete'));
  for(const file of ['cover.jpg','demo-scene.js','camera-scanner.js','modules/turismo/assets/clouds','packages/tools/ai','projects/smarttwin/scenes/vr-robot-dispatch.json'])
    assert(!fs.existsSync(path.join(site,file)),file);
  const fixture=await staticServer(site);
  const report={exceptions:[],consoleErrors:[],failedRequests:[],responses:[],screenshots:[]};
  fixture.certificate=require('./test-tls.cjs')();
  fixture.chromeArgs=['--mute-audio','--window-size=1440,900'];
  fixture.renderBackend='d3d11';
  try{
    await withBrowser(fixture,report,async b=>{
      await b.send('Network.setBlockedURLs',{urls:['*googlevideo.com/*','*/videoplayback*','*.mp3*','*.m4a*','*.m3u8*']});
      await isolateDemoVideo(b);
      const wait=expr=>b.until(()=>b.evaluate(expr),expr,70000);
      await b.send('Page.navigate',{url:fixture.origin+'/webxr-simulator/#inicio'});
      await wait('!!window.smartTwinGallery');
      assert.deepEqual(await b.call(()=>[...document.querySelectorAll('#welcome [id^="explore-"]')].filter(e=>e.getClientRects().length).map(e=>e.id)),['explore-artes']);
      assert(await b.evaluate('!document.getElementById("standard-hall").hidden'));
      await b.evaluate('document.getElementById("standard-hall").click()');
      await wait('window.smartTwinViewer?.getStats().primaryRenders>=5');
      assert(await b.evaluate('smartTwinViewer.context.editorRoots.hall.getObjectByName("xylophone").visible && !document.querySelector(".lobby-choices [data-module=industria]")'));
      await b.evaluate('history.back()');
      await wait('!window.smartTwinViewer && location.hash==="#inicio"');
      await b.evaluate('document.getElementById("explore-artes").click()');
      await wait('!document.getElementById("module-home").hidden');
      await b.evaluate('document.querySelector("[data-project=atelier] .project-card").click();document.getElementById("module-lobby").click()');
      await wait('window.smartTwinViewer?.getStats().primaryRenders>=8 || document.body.classList.contains("gallery-open")');
      assert(await b.evaluate('!!window.smartTwinViewer'),await b.evaluate('document.body.innerText.slice(-550)'));
      assert(await b.evaluate('smartTwinViewer.getStats().moduleId==="artes" && !document.querySelector(".lobby-choices [data-module]")'));
      assert(await b.evaluate('!smartTwinViewer.context.hallModules.xrRows().some(row=>row[0].startsWith("module-"))'));
      await b.evaluate('smartTwinViewer.context.hallModules.visit("angel")');
      await wait('smartTwinViewer.context.room===2');
      await b.send('Page.navigate',{url:fixture.origin+'/webxr-simulator/?test=direct#demostracion/industria'});
      await wait('!!window.smartTwinGallery && document.body.classList.contains("gallery-open")');
      assert(await b.evaluate('!window.smartTwinViewer'));
    });
    assert.deepEqual(report.exceptions,[]);
    console.log(JSON.stringify({dir,bytes,skipped,errors:report.consoleErrors.slice(0,3)}));
  }catch(error){console.log(JSON.stringify([report.responses.filter(row=>row.status>=400).slice(-10),report.consoleErrors.slice(-5),report.exceptions.slice(-3)]).slice(-1900));throw error;}finally{await fixture.close();}
}
run().catch(error=>{console.error(error.stack);process.exitCode=1;});
